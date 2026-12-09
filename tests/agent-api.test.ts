import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../server/src/app'
import type { Collector } from '../server/src/collector'
import { addPlayer, openDatabase, saveSnapshot, type DB } from '../server/src/db'
import { saveHttpLog } from '../server/src/http-db'
import { saveIpRecord } from '../server/src/ip-db'
import { saveLog } from '../server/src/log-db'
import type { RatingData } from '../shared/types'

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

let app: FastifyInstance | null = null

function createCollector(db: DB): Collector {
  async function collectOne(playerId: string) {
    saveSnapshot(db, playerId, data)
    return { playerId, ok: true, rating: data.rating, saved: true }
  }
  return { collectOne, collectAll: async (ids) => Promise.all(ids.map(collectOne)) }
}

afterEach(async () => {
  await app?.close()
  app = null
})

async function createApp(): Promise<{ server: FastifyInstance; db: DB }> {
  const db = openDatabase(':memory:')
  app = await buildApp({ db, collector: createCollector(db) })
  return { server: app, db }
}

function seed(db: DB): void {
  addPlayer(db, 'a#1')
  saveSnapshot(db, 'a#1', data)
  saveIpRecord(db, '1.2.3.4')
  saveLog(db, { project: 'ip', category: 'business', level: 'info', message: '采集成功' })
  saveHttpLog(db, {
    project: 'ip', method: 'GET', url: 'https://example.com',
    requestHeaders: null, requestBody: null, statusCode: 200,
    responseHeaders: null, responseBody: null, responseBodyBytes: 0, responseBodyHash: null,
    durationMs: 10, error: null,
  })
}

describe('agent 查询入口', () => {
  it('入口返回自描述清单与轻量概览', async () => {
    const { server, db } = await createApp()
    seed(db)
    const response = await server.inject({ method: 'GET', url: '/api/agent' })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.meta.service, 'dataCollect')
    assert.deepEqual(body.meta.resources.map((item: { name: string }) => item.name),
      ['players', 'ratings', 'rating-report', 'snapshots', 'ip', 'logs', 'http-logs'])
    assert.match(body.meta.baseUrl, /^http:\/\//)
    assert.equal(body.meta.mcpUrl, `${body.meta.baseUrl}/mcp`)
    assert.equal(body.data, undefined)
    assert.deepEqual(body.overview,
      { players: 1, snapshots: 1, ipRecords: 1, logs: 1, httpLogs: 1 })
  })

  it('按资源分别查询', async () => {
    const { server, db } = await createApp()
    seed(db)
    for (const [q, check] of [
      ['players', (body: unknown[]) => assert.equal(body.length, 1)],
      ['ratings', (body: unknown[]) => assert.equal(body.length, 1)],
      ['ip', (body: { totalRecords: number }) => assert.equal(body.totalRecords, 1)],
      ['logs', (body: unknown[]) => assert.equal(body.length, 1)],
      ['http-logs', (body: unknown[]) => assert.equal(body.length, 1)],
    ] as const) {
      const response = await server.inject({ method: 'GET', url: `/api/agent/query?q=${q}` })
      assert.equal(response.statusCode, 200, q)
      check(response.json())
    }
    const snapshots = await server.inject({ method: 'GET', url: '/api/agent/query?q=snapshots&playerId=a%231' })
    assert.equal(snapshots.json().length, 1)
  })

  it('隐藏分查询每个玩家只返回最新一条', async () => {
    const { server, db } = await createApp()
    seed(db)
    addPlayer(db, 'b#2')
    saveSnapshot(db, 'b#2', data)
    saveSnapshot(db, 'a#1', { ...data, rating: 1800 }, '2099-01-01T00:00:00.000Z')

    const response = await server.inject({ method: 'GET', url: '/api/agent/query?q=ratings' })
    assert.equal(response.statusCode, 200)
    const ratings = response.json()
    assert.equal(ratings.length, 2)
    assert.deepEqual(Object.keys(ratings[0]), ['playerId', 'rating', 'collectedAt'])
    assert.equal(ratings.find((item: { playerId: string }) => item.playerId === 'a#1').collectedAt,
      '2099-01-01T00:00:00.000Z')
  })

  it('HTTP 定制报表查询每个玩家一条且取最新采集对应的源站时间', async () => {
    const { server, db } = await createApp()
    seed(db)
    saveSnapshot(db, 'a#1',
      { ...data, rating: 1750, remoteLastMatchTime: '2026-11-21T00:00:00.000Z' },
      '2099-01-01T00:00:00.000Z')

    const response = await server.inject({ method: 'GET', url: '/api/agent/query?q=rating-report' })
    assert.equal(response.statusCode, 200)
    const reports = response.json()
    assert.equal(reports.length, 1)
    assert.deepEqual(reports[0], {
      playerId: 'a#1', rating: 1750,
      remoteLastMatchTime: '2026-11-21T00:00:00.000Z',
      collectedAt: '2099-01-01T00:00:00.000Z',
    })
    assert.deepEqual(Object.keys(reports[0]), ['playerId', 'rating', 'remoteLastMatchTime', 'collectedAt'])
  })

  it('IP 查询限制 records 条数但保留全量总数与时段', async () => {
    const { server, db } = await createApp()
    for (let i = 0; i < 5; i++) {
      saveIpRecord(db, '1.2.3.4', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString())
    }
    const response = await server.inject({ method: 'GET', url: '/api/agent/query?q=ip&limit=2' })
    const body = response.json()
    assert.equal(body.totalRecords, 5)
    assert.equal(body.records.length, 2)
    assert.equal(body.periods.length, 1)
  })

  it('limit 超限时夹紧到上限', async () => {
    const { server } = await createApp()
    const response = await server.inject({ method: 'GET', url: '/api/agent/query?q=logs&limit=99999' })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), [])
  })

  it('非法参数返回 400', async () => {
    const { server } = await createApp()
    assert.equal((await server.inject({ method: 'GET', url: '/api/agent/query' })).statusCode, 400)
    assert.equal((await server.inject({ method: 'GET', url: '/api/agent/query?q=unknown' })).statusCode, 400)
    assert.equal((await server.inject({ method: 'GET', url: '/api/agent/query?q=snapshots' })).statusCode, 400)
  })
})
