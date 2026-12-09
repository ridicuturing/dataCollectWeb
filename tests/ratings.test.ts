import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { addPlayer, openDatabase, saveSnapshot, type DB } from '../server/src/db'
import { queryRatingReports, queryRatings } from '../server/src/query-service'
import type { RatingData } from '../shared/types'

function data(rating: number): RatingData {
  return {
    gameName: '测试玩家', tagLine: '12345', platformId: 'NJ100',
    rating, ratingType: 0, marginOfError: 50, remoteLastMatchTime: '2026-11-18T00:00:00.000Z',
    matches: [], performanceScore: 60, performanceComment: [],
  }
}

describe('最新隐藏分查询', () => {
  it('每个玩家只返回最新一条，字段最小', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'b#2')
    addPlayer(db, 'a#1')
    saveSnapshot(db, 'a#1', data(1700), '2026-01-01T00:00:00.000Z')
    saveSnapshot(db, 'a#1', data(1750), '2026-01-01T00:01:00.000Z')
    saveSnapshot(db, 'b#2', data(1800), '2026-01-01T00:02:00.000Z')

    const ratings = queryRatings(db)
    assert.deepEqual(ratings, [
      { playerId: 'a#1', rating: 1750, collectedAt: '2026-01-01T00:01:00.000Z' },
      { playerId: 'b#2', rating: 1800, collectedAt: '2026-01-01T00:02:00.000Z' },
    ])
    assert.deepEqual(Object.keys(ratings[0]), ['playerId', 'rating', 'collectedAt'])
  })

  it('空库返回空数组', () => {
    assert.deepEqual(queryRatings(openDatabase(':memory:')), [])
  })

  it('定制报表返回最新分数、源站隐藏分更新时间与采集时间，字段限定', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'b#2')
    addPlayer(db, 'a#1')
    const updated = { ...data(1750), remoteLastMatchTime: '2026-11-21T00:00:00.000Z' }
    saveSnapshot(db, 'a#1', data(1700), '2026-01-01T00:00:00.000Z')
    saveSnapshot(db, 'a#1', updated, '2026-01-01T00:01:00.000Z')
    // 数据未变化：不新增快照与采样点，采集时间保持最近一次变化
    saveSnapshot(db, 'a#1', updated, '2026-01-01T00:02:00.000Z')
    saveSnapshot(db, 'b#2', data(1800), '2026-01-01T00:03:00.000Z')

    const reports = queryRatingReports(db)
    assert.deepEqual(reports, [
      { playerId: 'a#1', rating: 1750, remoteLastMatchTime: '2026-11-21T00:00:00.000Z', collectedAt: '2026-01-01T00:01:00.000Z' },
      { playerId: 'b#2', rating: 1800, remoteLastMatchTime: '2026-11-18T00:00:00.000Z', collectedAt: '2026-01-01T00:03:00.000Z' },
    ])
    assert.deepEqual(Object.keys(reports[0]), ['playerId', 'rating', 'remoteLastMatchTime', 'collectedAt'])
  })

  it('定制报表空库返回空数组', () => {
    assert.deepEqual(queryRatingReports(openDatabase(':memory:')), [])
  })

  it('只查最小字段，不读取全量流水', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    saveSnapshot(db, 'a#1', data(1700), '2026-01-01T00:00:00.000Z')
    const statements: string[] = []
    const spyDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== 'prepare') return Reflect.get(target, prop, receiver)
        return (sql: string) => {
          statements.push(sql)
          return target.prepare(sql)
        }
      },
    }) as DB

    queryRatings(spyDb)
    assert.ok(statements.some((sql) => sql.includes('player_id, rating, collected_at') && sql.includes('ROW_NUMBER()')))
    assert.ok(!statements.some((sql) => /SELECT \* FROM rating_samples/.test(sql)))
  })
})
