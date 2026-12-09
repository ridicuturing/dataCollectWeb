import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../server/src/app'
import type { Collector } from '../server/src/collector'
import { PORT, PUBLIC_HOST } from '../server/src/config'
import { latestSnapshot, openDatabase, recordCollection, saveSnapshot, type DB } from '../server/src/db'
import type { RatingData } from '../shared/types'

let app: FastifyInstance | null = null

const data: RatingData = {
  gameName: '测试玩家',
  tagLine: '12345',
  platformId: 'NJ100',
  rating: 1700,
  ratingType: 0,
  marginOfError: 50,
  remoteLastMatchTime: '2026-11-18T00:00:00.000Z',
  matches: [],
  performanceScore: 60,
  performanceComment: [],
}

function createCollector(db: DB): Collector {
  async function collectOne(playerId: string) {
    const saved = latestSnapshot(db, playerId)?.rating !== data.rating
    if (saved) saveSnapshot(db, playerId, data)
    return { playerId, ok: true, rating: data.rating, saved }
  }
  return {
    collectOne,
    collectAll: async (ids) => Promise.all(ids.map(collectOne)),
  }
}

afterEach(async () => {
  await app?.close()
  app = null
})

async function createApp(): Promise<FastifyInstance> {
  const db = openDatabase(':memory:')
  app = await buildApp({ db, collector: createCollector(db) })
  return app
}

describe('接口', () => {
  it('健康检查返回服务名与稳定 id', async () => {
    const server = await createApp()
    const response = await server.inject({ method: 'GET', url: '/health' })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().name, 'aram-rating-collector')
    assert.equal(response.json().id, 'd937530a-8570-47ff-a73a-8646b73fc1a8')
  })

  it('健康检查的 homepage 指向后端端口与局域网地址', async () => {
    const server = await createApp()
    const response = await server.inject({ method: 'GET', url: '/health' })
    assert.equal(response.json().homepage, `http://${PUBLIC_HOST}:${PORT}/`)
    assert.notEqual(response.json().homepage, 'http://127.0.0.1:58237/')
  })

  it('后端托管前端构建产物，根路径返回首页', async () => {
    const webRoot = mkdtempSync(join(tmpdir(), 'dataCollect-web-'))
    writeFileSync(join(webRoot, 'index.html'), '<div id="root"></div>')
    try {
      const db = openDatabase(':memory:')
      app = await buildApp({ db, collector: createCollector(db), webRoot })
      const response = await app.inject({ method: 'GET', url: '/' })
      assert.equal(response.statusCode, 200)
      assert.match(response.body, /id="root"/)
    } finally {
      rmSync(webRoot, { recursive: true, force: true })
    }
  })

  it('拒绝非法玩家编号', async () => {
    const server = await createApp()
    const response = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'invalid' } })
    assert.equal(response.statusCode, 400)
  })

  it('新增玩家后触发一次采集并出现在列表中', async () => {
    const server = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'fixture#00001' } })
    assert.equal(created.statusCode, 201)
    assert.equal(created.json().collect.ok, true)

    const listed = await server.inject({ method: 'GET', url: '/api/players' })
    assert.equal(listed.json().length, 1)
    assert.equal(listed.json()[0].latestRating, 1700)
    assert.equal(listed.json()[0].latestRemoteLastMatchTime, data.remoteLastMatchTime)
    assert.equal(listed.json()[0].trend.length, 1)
    assert.equal(listed.json()[0].trend[0].rating, 1700)
    assert.equal(typeof listed.json()[0].trend[0].collectedAt, 'string')
    assert.ok(listed.json()[0].stats)
    assert.equal(listed.json()[0].platformId, 'NJ100')
    assert.equal(listed.json()[0].performanceScore, 60)
  })

  it('玩家改名后列表与新编号的历史数据一致', async () => {
    const server = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'Roxy#59746' } })
    const id = created.json().player.id as number

    const renamed = await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'Zeus#51036' } })
    assert.equal(renamed.statusCode, 200)
    assert.equal(renamed.json().player.playerId, 'Zeus#51036')

    const listed = await server.inject({ method: 'GET', url: '/api/players' })
    assert.equal(listed.json()[0].playerId, 'Zeus#51036')
    assert.equal(listed.json()[0].snapshotCount, 1)

    const snapshots = await server.inject({ method: 'GET', url: `/api/players/${id}/snapshots` })
    assert.equal(snapshots.statusCode, 200)
    assert.equal(snapshots.json()[0].playerId, 'Zeus#51036')
  })

  it('改名拒绝非法编号、重复编号与不存在的玩家', async () => {
    const server = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'a#1' } })
    const id = created.json().player.id as number
    await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'b#2' } })

    assert.equal((await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'invalid' } })).statusCode, 400)
    assert.equal((await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'b#2' } })).statusCode, 409)
    assert.equal((await server.inject({ method: 'PUT', url: '/api/players/999', payload: { playerId: 'c#3' } })).statusCode, 404)
  })

  it('无 body 但带 JSON 请求头的采集请求正常', async () => {
    const server = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'a#1' } })
    const id = created.json().player.id as number
    const headers = { 'Content-Type': 'application/json' }

    const collect = await server.inject({ method: 'POST', url: `/api/players/${id}/collect`, headers })
    assert.equal(collect.statusCode, 200)

    const all = await server.inject({ method: 'POST', url: '/api/collect/all', headers })
    assert.equal(all.statusCode, 200)

    const remove = await server.inject({ method: 'DELETE', url: `/api/players/${id}`, headers })
    assert.equal(remove.statusCode, 200)
  })

  it('手动采集与快照查询', async () => {
    const server = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'a#1' } })
    const id = created.json().player.id as number

    const collected = await server.inject({ method: 'POST', url: `/api/players/${id}/collect` })
    assert.equal(collected.json().result.ok, true)
    assert.equal(collected.json().result.saved, false)

    const snapshots = await server.inject({ method: 'GET', url: `/api/players/${id}/snapshots?limit=5` })
    assert.equal(snapshots.json().length, 1)
  })

  it('玩家列表返回分数差异与最后采集状态', async () => {
    const db = openDatabase(':memory:')
    const collectOne: Collector['collectOne'] = async (playerId) => {
      saveSnapshot(db, playerId, data, '2026-11-18T01:00:00.000Z')
      recordCollection(db, playerId, true, null, '2026-11-18T01:00:00.000Z')
      return { playerId, ok: true, rating: data.rating, saved: true }
    }
    app = await buildApp({ db, collector: { collectOne, collectAll: async (ids) => Promise.all(ids.map(collectOne)) } })
    await app.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'a#1' } })
    saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-18T01:10:00.000Z')
    recordCollection(db, 'a#1', false, '未找到召唤师', '2026-11-18T01:10:00.000Z')

    const listed = await app.inject({ method: 'GET', url: '/api/players' })
    assert.equal(listed.json()[0].previousRating, 1700)
    assert.equal(listed.json()[0].ratingDelta, 50)
    assert.deepEqual(listed.json()[0].lastCollect, {
      collectedAt: '2026-11-18T01:10:00.000Z', lastSuccessAt: '2026-11-18T01:00:00.000Z',
      ok: false, error: '未找到召唤师',
    })
  })
})
