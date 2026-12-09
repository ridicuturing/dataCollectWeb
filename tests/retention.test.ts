import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { openDatabase } from '../server/src/db'
import { cleanupExpiredData } from '../server/src/retention'

const DAY = 24 * 60 * 60 * 1000

function seed(db: ReturnType<typeof openDatabase>, createdAt: string): void {
  db.prepare('INSERT INTO http_logs (project, method, url, duration_ms, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('aram', 'GET', 'https://example.test', 0, createdAt)
  db.prepare('INSERT INTO logs (project, category, level, message, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('system', 'technical', 'info', 'test', createdAt)
  db.prepare('INSERT INTO snapshots (player_id, collected_at, payload) VALUES (?, ?, ?)')
    .run('a#1', createdAt, '{}')
}

describe('过期数据清理', () => {
  it('删除超过保留期的记录，保留期内的记录不动', () => {
    const db = openDatabase(':memory:')
    const old = new Date(Date.now() - 10 * DAY).toISOString()
    const recent = new Date(Date.now() - 1 * DAY).toISOString()
    seed(db, old)
    seed(db, recent)

    const result = cleanupExpiredData(db, { httpLogDays: 7, logDays: 7, snapshotDays: 7 })

    assert.equal(result.httpLogs, 1)
    assert.equal(result.logs, 1)
    assert.equal(result.snapshots, 1)
    assert.equal(db.prepare('SELECT count(*) AS n FROM http_logs').get()?.n, 1)
    assert.equal(db.prepare('SELECT count(*) AS n FROM logs').get()?.n, 1)
    assert.equal(db.prepare('SELECT count(*) AS n FROM snapshots').get()?.n, 1)
    assert.equal(db.prepare('SELECT created_at FROM http_logs').get()?.created_at, recent)
  })

  it('天数为 0 时跳过对应表清理', () => {
    const db = openDatabase(':memory:')
    seed(db, new Date(Date.now() - 100 * DAY).toISOString())

    const result = cleanupExpiredData(db, { httpLogDays: 0, logDays: 0, snapshotDays: 0 })

    assert.equal(result.httpLogs, 0)
    assert.equal(result.logs, 0)
    assert.equal(result.snapshots, 0)
    assert.equal(db.prepare('SELECT count(*) AS n FROM http_logs').get()?.n, 1)
  })
})
