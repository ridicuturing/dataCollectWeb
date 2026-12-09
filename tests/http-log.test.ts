import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildApp } from '../server/src/app'
import type { Collector } from '../server/src/collector'
import { openDatabase } from '../server/src/db'
import { createLoggedFetch, createLoggedTextFetcher, isAnomalyStatus } from '../server/src/http-client'
import { listHttpLogs } from '../server/src/http-db'
import { listLogs, saveLog } from '../server/src/log-db'

describe('HTTP 记录', () => {
  it('普通成功请求不写入 HTTP 日志', async () => {
    const db = openDatabase(':memory:')
    const fetcher = createLoggedFetch(db, 'test', async () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    }))
    const response = await fetcher('https://example.com/api', {
      method: 'POST',
      headers: { 'X-Test': 'yes' },
      body: 'hello',
    })
    assert.equal(response.status, 200)
    assert.equal(await response.text(), '{"ok":true}')

    assert.equal(listHttpLogs(db).length, 0)
  })

  it('非 2xx 请求保留完整响应体', async () => {
    const db = openDatabase(':memory:')
    const fetcher = createLoggedFetch(db, 'test', async () => ({
      status: 500,
      headers: {},
      body: '{"error":"boom"}',
    }))
    await fetcher('https://example.com/api')

    const log = listHttpLogs(db)[0]
    assert.equal(log.statusCode, 500)
    assert.equal(log.responseBody, '{"error":"boom"}')
    assert.equal(log.responseBodyBytes, Buffer.byteLength('{"error":"boom"}'))
  })

  it('失败请求也保留可诊断字段', async () => {
    const db = openDatabase(':memory:')
    const fetcher = createLoggedFetch(db, 'test', async () => { throw new Error('网络错误') })
    await assert.rejects(() => fetcher('https://example.com'))
    const log = listHttpLogs(db)[0]
    assert.equal(log.error, '网络错误')
    assert.equal(log.statusCode, null)
    assert.equal(log.responseBodyBytes, 0)
    assert.equal(log.responseBodyHash, null)
  })

  it('只有非 2xx 视为异常', () => {
    assert.equal(isAnomalyStatus(200), false)
    assert.equal(isAnomalyStatus(299), false)
    assert.equal(isAnomalyStatus(429), true)
    assert.equal(isAnomalyStatus(503), true)
  })

  it('失败请求也记录错误信息', async () => {
    const db = openDatabase(':memory:')
    const fetcher = createLoggedFetch(db, 'test', async () => { throw new Error('网络错误') })
    await assert.rejects(() => fetcher('https://example.com'))
    const logs = listHttpLogs(db)
    assert.equal(logs.length, 1)
    assert.equal(logs[0].error, '网络错误')
    assert.equal(logs[0].statusCode, null)
  })

  it('文本请求器成功时不写日志', async () => {
    const db = openDatabase(':memory:')
    const fetcher = createLoggedTextFetcher(db, 'ip', async () => ({ status: 200, headers: {}, body: '1.2.3.4' }))
    assert.equal(await fetcher('https://example.com/ip'), '1.2.3.4')
    assert.equal(listHttpLogs(db).length, 0)
  })

  it('可按子项目筛选 HTTP 记录', async () => {
    const db = openDatabase(':memory:')
    const make = (project: string) => createLoggedFetch(db, project, async () => ({ status: 500, headers: {}, body: 'fail' }))
    await make('aram')('https://a.com')
    await make('ip')('https://b.com')
    assert.equal(listHttpLogs(db, 'aram').length, 1)
    assert.equal(listHttpLogs(db).length, 2)
  })
})

describe('日志分类', () => {
  it('技术日志与业务日志分别存储，可按类型与子项目筛选', () => {
    const db = openDatabase(':memory:')
    saveLog(db, { project: 'system', category: 'technical', level: 'info', message: '服务启动' })
    saveLog(db, { project: 'ip', category: 'business', level: 'info', message: 'IP 记录成功' })
    assert.equal(listLogs(db, 'technical').length, 1)
    assert.equal(listLogs(db, 'business').length, 1)
    assert.equal(listLogs(db, 'business', 'ip').length, 1)
    assert.equal(listLogs(db, 'business', 'aram').length, 0)
  })

  it('日志接口可查询 HTTP 记录与分类日志', async () => {
    const db = openDatabase(':memory:')
    const collector: Collector = {
      collectOne: async (playerId) => ({ playerId, ok: true }),
      collectAll: async () => [],
    }
    const app = await buildApp({ db, collector })
    try {
      saveLog(db, { project: 'ip', category: 'business', level: 'info', message: 'IP 记录成功' })
      const fetcher = createLoggedFetch(db, 'aram', async () => ({ status: 500, headers: {}, body: 'fail' }))
      await fetcher('https://example.com')

      const http = await app.inject({ method: 'GET', url: '/api/http-logs' })
      assert.equal(http.json().length, 1)
      assert.equal(http.json()[0].url, 'https://example.com')

      const business = await app.inject({ method: 'GET', url: '/api/logs?category=business&project=ip' })
      assert.equal(business.json().length, 1)
      assert.equal(business.json()[0].message, 'IP 记录成功')
    } finally {
      await app.close()
    }
  })
})
