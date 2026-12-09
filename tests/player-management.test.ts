import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../server/src/app'
import type { Collector } from '../server/src/collector'
import { openDatabase, saveSnapshot, type DB } from '../server/src/db'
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

async function createApp(): Promise<{ server: FastifyInstance; db: DB }> {
  const db = openDatabase(':memory:')
  const collectOne: Collector['collectOne'] = async (playerId) => {
    saveSnapshot(db, playerId, data)
    return { playerId, ok: true, rating: data.rating, saved: true }
  }
  app = await buildApp({ db, collector: { collectOne, collectAll: async (ids) => Promise.all(ids.map(collectOne)) } })
  return { server: app, db }
}

afterEach(async () => {
  await app?.close()
  app = null
})

describe('用户管理', () => {
  it('新增用户后出现在列表并触发一次采集', async () => {
    const { server } = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'A#1' } })
    assert.equal(created.statusCode, 201)
    assert.equal(created.json().collect.ok, true)

    const listed = await server.inject({ method: 'GET', url: '/api/players' })
    assert.deepEqual(listed.json().map((player: { playerId: string }) => player.playerId), ['A#1'])
    assert.equal(listed.json()[0].snapshotCount, 1)
  })

  it('修改用户编号后列表与历史数据同步迁移', async () => {
    const { server } = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'A#1' } })
    const id = created.json().player.id as number

    const renamed = await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'B#2' } })
    assert.equal(renamed.statusCode, 200)
    assert.equal(renamed.json().player.playerId, 'B#2')

    const listed = await server.inject({ method: 'GET', url: '/api/players' })
    assert.equal(listed.json()[0].playerId, 'B#2')
    assert.equal(listed.json()[0].snapshotCount, 1)
    const snapshots = await server.inject({ method: 'GET', url: `/api/players/${id}/snapshots` })
    assert.equal(snapshots.json()[0].playerId, 'B#2')
  })

  it('删除用户后列表与历史数据清除', async () => {
    const { server, db } = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'A#1' } })
    const id = created.json().player.id as number

    const removed = await server.inject({ method: 'DELETE', url: `/api/players/${id}` })
    assert.equal(removed.statusCode, 200)
    assert.equal(removed.json().ok, true)

    const listed = await server.inject({ method: 'GET', url: '/api/players' })
    assert.equal(listed.json().length, 0)
    for (const table of ['players', 'snapshots', 'rating_samples']) {
      const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
      assert.equal(row.count, 0)
    }
  })

  it('拒绝非法编号、重复编号与不存在的用户', async () => {
    const { server } = await createApp()
    const created = await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'A#1' } })
    const id = created.json().player.id as number
    await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'B#2' } })

    assert.equal((await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'invalid' } })).statusCode, 400)
    assert.equal((await server.inject({ method: 'POST', url: '/api/players', payload: { playerId: 'A#1' } })).statusCode, 409)
    assert.equal((await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'invalid' } })).statusCode, 400)
    assert.equal((await server.inject({ method: 'PUT', url: `/api/players/${id}`, payload: { playerId: 'B#2' } })).statusCode, 409)
    assert.equal((await server.inject({ method: 'PUT', url: '/api/players/999', payload: { playerId: 'C#3' } })).statusCode, 404)
    assert.equal((await server.inject({ method: 'DELETE', url: '/api/players/999' })).statusCode, 404)
  })
})
