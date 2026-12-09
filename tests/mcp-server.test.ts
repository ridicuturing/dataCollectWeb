import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildApp } from '../server/src/app'
import type { Collector } from '../server/src/collector'
import { addPlayer, openDatabase, saveSnapshot, type DB } from '../server/src/db'
import { saveIpRecord } from '../server/src/ip-db'
import { createDataMcpHandler } from '../server/src/mcp-server'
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

type Handler = ReturnType<typeof createDataMcpHandler>

function rpc(method: string, params?: unknown): Request {
  return new Request('http://localhost/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

async function call(handler: Handler, method: string, params?: unknown): Promise<any> {
  const response = await handler.fetch(rpc(method, params))
  const text = await response.text()
  const line = text.split('\n').find((item) => item.startsWith('data:'))
  assert.ok(line, `响应中没有 data 行: ${text}`)
  return JSON.parse(line.slice(5).trim())
}

function toolText(body: any): string {
  return body.result.content[0].text as string
}

function seed(db: DB): void {
  addPlayer(db, 'a#1')
  saveSnapshot(db, 'a#1', data)
}

describe('MCP server', () => {
  it('tools/list 暴露全部查询工具', async () => {
    const handler = createDataMcpHandler(openDatabase(':memory:'))
    const body = await call(handler, 'tools/list')
    const names = (body.result.tools as Array<{ name: string }>).map((tool) => tool.name)
    assert.deepEqual(names,
      ['get_overview', 'list_players', 'query_ratings', 'query_rating_report', 'get_snapshots', 'query_ip', 'query_logs', 'query_http_logs'])
  })

  it('tools/call 返回真实数据', async () => {
    const db = openDatabase(':memory:')
    seed(db)
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'list_players', arguments: {} })
    const players = JSON.parse(toolText(body)) as Array<{ playerId: string }>
    assert.equal(players.length, 1)
    assert.equal(players[0].playerId, 'a#1')
  })

  it('query_ratings 返回每个玩家的最新隐藏分', async () => {
    const db = openDatabase(':memory:')
    seed(db)
    addPlayer(db, 'b#2')
    saveSnapshot(db, 'b#2', data)
    saveSnapshot(db, 'a#1', { ...data, rating: 1800 }, '2099-01-01T00:00:00.000Z')
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'query_ratings', arguments: {} })
    const ratings = JSON.parse(toolText(body)) as Array<Record<string, unknown>>
    assert.equal(ratings.length, 2)
    assert.deepEqual(Object.keys(ratings[0]), ['playerId', 'rating', 'collectedAt'])
    assert.deepEqual(ratings.map((item) => item.playerId), ['a#1', 'b#2'])
    assert.equal(ratings[0].collectedAt, '2099-01-01T00:00:00.000Z')
  })

  it('query_rating_report 返回最新分数、源站隐藏分更新时间与采集时间', async () => {
    const db = openDatabase(':memory:')
    seed(db)
    addPlayer(db, 'b#2')
    saveSnapshot(db, 'a#1',
      { ...data, rating: 1750, remoteLastMatchTime: '2026-11-21T00:00:00.000Z' },
      '2099-01-01T00:00:00.000Z')
    saveSnapshot(db, 'b#2', data, '2099-01-01T00:01:00.000Z')
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'query_rating_report', arguments: {} })
    const reports = JSON.parse(toolText(body)) as Array<Record<string, unknown>>
    assert.equal(reports.length, 2)
    assert.deepEqual(Object.keys(reports[0]), ['playerId', 'rating', 'remoteLastMatchTime', 'collectedAt'])
    assert.deepEqual(reports[0], {
      playerId: 'a#1', rating: 1750,
      remoteLastMatchTime: '2026-11-21T00:00:00.000Z',
      collectedAt: '2099-01-01T00:00:00.000Z',
    })
  })

  it('带参数的 tools/call 返回指定玩家快照', async () => {
    const db = openDatabase(':memory:')
    seed(db)
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', {
      name: 'get_snapshots',
      arguments: { playerId: 'a#1', limit: 5 },
    })
    const snapshots = JSON.parse(toolText(body)) as unknown[]
    assert.equal(snapshots.length, 1)
  })

  it('get_overview 返回轻量概览', async () => {
    const db = openDatabase(':memory:')
    seed(db)
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'get_overview', arguments: {} })
    const overview = JSON.parse(toolText(body)) as { players: number; snapshots: number }
    assert.equal(overview.players, 1)
    assert.equal(overview.snapshots, 1)
  })

  it('query_ip 支持限制返回条数', async () => {
    const db = openDatabase(':memory:')
    for (let i = 0; i < 3; i++) {
      saveIpRecord(db, '1.2.3.4', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString())
    }
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'query_ip', arguments: { limit: 1 } })
    const result = JSON.parse(toolText(body)) as { totalRecords: number; records: unknown[] }
    assert.equal(result.totalRecords, 3)
    assert.equal(result.records.length, 1)
  })

  it('query_ip 限量返回记录但保留全量时段', async () => {
    const db = openDatabase(':memory:')
    for (let i = 0; i < 6; i++) {
      saveIpRecord(db, i < 3 ? '1.2.3.4' : '5.6.7.8', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString())
    }
    const handler = createDataMcpHandler(db)
    const body = await call(handler, 'tools/call', { name: 'query_ip', arguments: { limit: 2 } })
    const result = JSON.parse(toolText(body)) as {
      totalRecords: number
      currentIp: string
      records: Array<{ id: number }>
      periods: Array<{ ip: string; endedAt: string | null }>
    }
    assert.equal(result.totalRecords, 6)
    assert.equal(result.currentIp, '5.6.7.8')
    assert.deepEqual(result.records.map((record) => record.id), [5, 6])
    assert.deepEqual(result.periods.map((period) => period.ip), ['1.2.3.4', '5.6.7.8'])
    assert.equal(result.periods[1].endedAt, null)
  })

  it('Fastify 的 /mcp 端点可响应 MCP 请求', async () => {
    const db = openDatabase(':memory:')
    const collector: Collector = {
      collectOne: async (playerId) => ({ playerId, ok: true, rating: 0, saved: false }),
      collectAll: async () => [],
    }
    const server = await buildApp({ db, collector })
    try {
      const response = await server.inject({
        method: 'POST',
        url: '/mcp',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      })
      assert.equal(response.statusCode, 200)
      assert.match(response.body, /get_overview/)
    } finally {
      await server.close()
    }
  })
})
