import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../server/src/app'
import { createCollector } from '../server/src/collector'
import { listSnapshots, openDatabase, type DB } from '../server/src/db'
import { createIpCollector } from '../server/src/ip-collector'
import { getNotificationSettings, listNotifications, setNotificationEnabled } from '../server/src/notification-db'
import { createNotificationService, type NotificationSender } from '../server/src/notification-service'
import { buildToastXml, NOTIFICATION_AUMID, NOTIFICATION_APP_NAME } from '../server/src/windows-notifier'
import type { RatingData } from '../shared/types'

const sample: RatingData = {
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

function fakeFetch(data: RatingData): typeof fetch {
  return (async () => new Response(JSON.stringify({ code: 200, message: '', data }), { status: 200 })) as typeof fetch
}

function fakeIpFetcher(getIp: () => string) {
  return async (url: string): Promise<string> => {
    if (url.includes('ip-api.com')) {
      return JSON.stringify({ status: 'success', country: 'CN', regionName: 'Guangdong', city: 'Shenzhen', isp: 'China Unicom' })
    }
    return getIp()
  }
}

function recordingSender(): { sender: NotificationSender; sent: Array<[string, string]> } {
  const sent: Array<[string, string]> = []
  return { sent, sender: async (title, message) => { sent.push([title, message]) } }
}

describe('通知记录与开关', () => {
  it('未设置时默认开启，开关可持久化', () => {
    const db = openDatabase(':memory:')
    assert.deepEqual(getNotificationSettings(db), { aram: true, ip: true })
    assert.deepEqual(setNotificationEnabled(db, 'ip', false), { aram: true, ip: false })
    assert.deepEqual(getNotificationSettings(db), { aram: true, ip: false })
  })

  it('发送结果写入通知记录', async () => {
    const db = openDatabase(':memory:')
    const { sender } = recordingSender()
    const notifier = createNotificationService(db, sender)
    const record = await notifier.notify('aram', '标题', '内容')
    assert.equal(record?.sent, true)
    assert.equal(listNotifications(db).length, 1)
    assert.equal(listNotifications(db)[0].title, '标题')
    assert.equal(listNotifications(db)[0].project, 'aram')
  })

  it('关闭的子项目不记录也不发送', async () => {
    const db = openDatabase(':memory:')
    setNotificationEnabled(db, 'aram', false)
    const { sender, sent } = recordingSender()
    const notifier = createNotificationService(db, sender)
    assert.equal(await notifier.notify('aram', '标题', '内容'), null)
    assert.equal(sent.length, 0)
    assert.equal(listNotifications(db).length, 0)
  })

  it('发送失败时记录错误且不中断调用', async () => {
    const db = openDatabase(':memory:')
    const notifier = createNotificationService(db, async () => { throw new Error('发送失败') })
    const record = await notifier.notify('ip', '标题', '内容')
    assert.equal(record?.sent, false)
    assert.equal(record?.error, '发送失败')
    assert.equal(listNotifications(db)[0].error, '发送失败')
  })
})

describe('数据变化通知', () => {
  it('隐藏分快照变化时通知，未变化时不通知', async () => {
    const db = openDatabase(':memory:')
    const { sender, sent } = recordingSender()
    const notifier = createNotificationService(db, sender)
    const collector = createCollector(db, fakeFetch(sample), notifier)
    await collector.collectOne('a#1')
    assert.equal(sent.length, 1)
    assert.match(sent[0][0], /隐藏分变化/)
    assert.match(sent[0][1], /首次采集/)
    await collector.collectOne('a#1')
    assert.equal(sent.length, 1)

    const changed = createCollector(db, fakeFetch({ ...sample, rating: 1800 }), notifier)
    await changed.collectOne('a#1')
    assert.equal(sent.length, 2)
    assert.match(sent[1][1], /▲100/)
    assert.match(sent[1][1], /上次 1700/)
  })

  it('隐藏分下降通知包含分数差异', async () => {
    const db = openDatabase(':memory:')
    const { sender, sent } = recordingSender()
    const notifier = createNotificationService(db, sender)
    await createCollector(db, fakeFetch(sample), notifier).collectOne('a#1')
    await createCollector(db, fakeFetch({ ...sample, rating: 1650 }), notifier).collectOne('a#1')
    assert.equal(sent.length, 2)
    assert.match(sent[1][1], /▼50/)
    assert.match(sent[1][1], /上次 1700/)
  })

  it('隐藏分未变化、仅其他字段变化时只保存快照不通知', async () => {
    const db = openDatabase(':memory:')
    const { sender, sent } = recordingSender()
    const notifier = createNotificationService(db, sender)
    await createCollector(db, fakeFetch(sample), notifier).collectOne('a#1')
    assert.equal(sent.length, 1)

    const changed = createCollector(db, fakeFetch({ ...sample, performanceScore: 99, remoteLastMatchTime: '2026-11-20T00:00:00.000Z' }), notifier)
    const result = await changed.collectOne('a#1')
    assert.equal(result.saved, true)
    assert.equal(sent.length, 1)
    assert.equal(listSnapshots(db, 'a#1').length, 2)
  })

  it('公网 IP 变化时通知，未变化时不通知', async () => {
    const db = openDatabase(':memory:')
    const { sender, sent } = recordingSender()
    const notifier = createNotificationService(db, sender)
    let currentIp = '1.1.1.1'
    const collector = createIpCollector(db, fakeIpFetcher(() => currentIp), notifier)
    await collector.collect()
    assert.equal(sent.length, 0)
    await collector.collect()
    assert.equal(sent.length, 0)

    currentIp = '2.2.2.2'
    await collector.collect()
    assert.equal(sent.length, 1)
    assert.match(sent[0][1], /1\.1\.1\.1 → 2\.2\.2\.2/)
  })
})

describe('通知点击跳转', () => {
  it('各子项目通知携带本平台对应页面网址', async () => {
    const db = openDatabase(':memory:')
    const urls: string[] = []
    const notifier = createNotificationService(db, async (_title, _message, url) => { urls.push(url) })
    await notifier.notify('aram', '标题', '内容')
    await notifier.notify('ip', '标题', '内容')
    assert.equal(urls.length, 2)
    assert.match(urls[0], /^http:\/\/.+\/lol\.html$/)
    assert.match(urls[1], /^http:\/\/.+\/ip\.html$/)
  })

  it('Toast 使用协议激活让按钮打开网址，并转义特殊字符', () => {
    const url = 'http://127.0.0.1:47381/lol.html?a=1&b=2'
    const xml = buildToastXml('标题<&>', '内容"&', url)
    assert.match(xml, /activationType="protocol"/)
    assert.match(xml, /查看详情/)
    assert.match(xml, /arguments="http:\/\/127\.0\.0\.1:47381\/lol\.html\?a=1&amp;b=2"/)
    assert.match(xml, /标题&lt;&amp;&gt;/)
    assert.match(xml, /内容&quot;&amp;/)
  })

  it('Toast 使用 dataCollect 署名与自定义 AUMID', () => {
    const xml = buildToastXml('标题', '内容', 'http://127.0.0.1:47381/lol.html')
    assert.match(xml, new RegExp(`placement="attribution">${NOTIFICATION_APP_NAME}<`))
    assert.match(xml, new RegExp(`launch="http://127\\.0\\.0\\.1:47381/lol\\.html" activationType="protocol"`))
    assert.equal(NOTIFICATION_AUMID, 'dataCollect.Notify')
  })
})

describe('通知接口', () => {
  let app: FastifyInstance | null = null

  afterEach(async () => {
    await app?.close()
    app = null
  })

  async function createApp(db: DB, sender: NotificationSender): Promise<FastifyInstance> {
    app = await buildApp({ db, collector: createCollector(db), notifier: createNotificationService(db, sender) })
    return app
  }

  it('查询通知记录与开关，修改开关并校验参数', async () => {
    const db = openDatabase(':memory:')
    const { sender } = recordingSender()
    const server = await createApp(db, sender)
    await createNotificationService(db, sender).notify('aram', '标题', '内容')

    const records = await server.inject({ method: 'GET', url: '/api/notifications' })
    assert.equal(records.json().length, 1)
    const settings = await server.inject({ method: 'GET', url: '/api/notifications/settings' })
    assert.deepEqual(settings.json(), { aram: true, ip: true })

    const updated = await server.inject({
      method: 'PUT',
      url: '/api/notifications/settings',
      payload: { project: 'ip', enabled: false },
    })
    assert.deepEqual(updated.json(), { aram: true, ip: false })
    const invalid = await server.inject({
      method: 'PUT',
      url: '/api/notifications/settings',
      payload: { project: 'unknown', enabled: true },
    })
    assert.equal(invalid.statusCode, 400)
  })

  it('测试通知接口发送并写入记录', async () => {
    const db = openDatabase(':memory:')
    const { sender, sent } = recordingSender()
    const server = await createApp(db, sender)
    const response = await server.inject({ method: 'POST', url: '/api/notifications/test' })
    assert.equal(response.json().sent, true)
    assert.equal(sent.length, 1)
    assert.equal(listNotifications(db).length, 1)
  })
})
