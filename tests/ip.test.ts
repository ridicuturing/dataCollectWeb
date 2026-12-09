import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildIpPeriods, countryName, localizeLocation, type IpRecord } from '../shared/ip'
import { openDatabase, type DB } from '../server/src/db'
import { buildApp } from '../server/src/app'
import { IP_COLLECT_INTERVAL_MINUTES } from '../server/src/config'
import type { Collector } from '../server/src/collector'
import { createIpCollector, fetchIpLocation, fetchPublicIp, parseIp, type IpCollector } from '../server/src/ip-collector'
import { fillLocationForIp, getIpInterval, localizeIpRecords, queryIpData, queryIpPage, saveIpRecord, setIpInterval } from '../server/src/ip-db'
import { createIpScheduler } from '../server/src/ip-scheduler'

function rec(id: number, ip: string, recordedAt: string): IpRecord {
  return { id, ip, recordedAt, location: null }
}

describe('IP 使用时间段', () => {
  it('单条记录为一段，结束时间为至今', () => {
    const periods = buildIpPeriods([rec(1, '1.1.1.1', '2026-01-01T00:00:00.000Z')])
    assert.equal(periods.length, 1)
    assert.equal(periods[0].ip, '1.1.1.1')
    assert.equal(periods[0].startedAt, '2026-01-01T00:00:00.000Z')
    assert.equal(periods[0].endedAt, null)
  })

  it('连续相同 IP 合并为一段，IP 变化则分段，最后一段至今', () => {
    const periods = buildIpPeriods([
      rec(1, '1.1.1.1', '2026-01-01T00:00:00.000Z'),
      rec(2, '1.1.1.1', '2026-01-01T00:01:00.000Z'),
      rec(3, '2.2.2.2', '2026-01-01T00:02:00.000Z'),
      rec(4, '2.2.2.2', '2026-01-01T00:03:00.000Z'),
    ])
    assert.equal(periods.length, 2)
    assert.deepEqual(periods[0], {
      ip: '1.1.1.1',
      startedAt: '2026-01-01T00:00:00.000Z',
      endedAt: '2026-01-01T00:02:00.000Z',
    })
    assert.equal(periods[1].ip, '2.2.2.2')
    assert.equal(periods[1].startedAt, '2026-01-01T00:02:00.000Z')
    assert.equal(periods[1].endedAt, null)
  })

  it('只记录变化点时，各段结束时间取下一段的开始时间', () => {
    const periods = buildIpPeriods([
      rec(1, '1.1.1.1', '2026-01-01T00:00:00.000Z'),
      rec(2, '2.2.2.2', '2026-01-05T00:00:00.000Z'),
      rec(3, '3.3.3.3', '2026-01-12T00:00:00.000Z'),
    ])
    assert.deepEqual(periods, [
      { ip: '1.1.1.1', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-05T00:00:00.000Z' },
      { ip: '2.2.2.2', startedAt: '2026-01-05T00:00:00.000Z', endedAt: '2026-01-12T00:00:00.000Z' },
      { ip: '3.3.3.3', startedAt: '2026-01-12T00:00:00.000Z', endedAt: null },
    ])
  })

  it('IP 切回旧值时视为新的一段', () => {
    const periods = buildIpPeriods([
      rec(1, '1.1.1.1', '2026-01-01T00:00:00.000Z'),
      rec(2, '2.2.2.2', '2026-01-01T00:01:00.000Z'),
      rec(3, '1.1.1.1', '2026-01-01T00:02:00.000Z'),
    ])
    assert.deepEqual(periods.map((p) => p.ip), ['1.1.1.1', '2.2.2.2', '1.1.1.1'])
  })

  it('乱序输入按时间排序后再合并', () => {
    const periods = buildIpPeriods([
      rec(2, '2.2.2.2', '2026-01-01T00:01:00.000Z'),
      rec(1, '1.1.1.1', '2026-01-01T00:00:00.000Z'),
      rec(3, '1.1.1.1', '2026-01-01T00:02:00.000Z'),
    ])
    assert.deepEqual(periods.map((p) => p.ip), ['1.1.1.1', '2.2.2.2', '1.1.1.1'])
    assert.equal(periods[2].endedAt, null)
  })
})

describe('公网 IP 查询', () => {
  it('校验 IPv4 与 IPv6，拒绝非法值', () => {
    assert.equal(parseIp(' 8.8.8.8 '), '8.8.8.8')
    assert.equal(parseIp('2001:db8::1'), '2001:db8::1')
    assert.throws(() => parseIp('999.1.1.1'))
    assert.throws(() => parseIp('not-an-ip'))
  })

  it('第一个回显服务成功即返回', async () => {
    const urls: string[] = []
    const ip = await fetchPublicIp(async (url) => {
      urls.push(url)
      return '1.2.3.4'
    })
    assert.equal(ip, '1.2.3.4')
    assert.equal(urls.length, 1)
    assert.match(urls[0], /^https:\/\//)
  })

  it('第一个回显服务失败时回退到下一个', async () => {
    const ip = await fetchPublicIp(async (url) => {
      if (url.includes('ipify')) throw new Error('网络错误')
      return '5.6.7.8'
    })
    assert.equal(ip, '5.6.7.8')
  })

  it('全部回显服务失败时抛错', async () => {
    await assert.rejects(() => fetchPublicIp(async () => { throw new Error('全部失败') }), /全部失败/)
  })

  it('中文源返回中文地址并把运营商转为中文', async () => {
    const location = await fetchIpLocation('1.2.3.4', async (url) => {
      assert.match(url, /ip-api\.com\/json\/1\.2\.3\.4/)
      return JSON.stringify({
        status: 'success', country: '中国', regionName: '广东', city: '深圳',
        isp: 'China Unicom Guangdong Province Network',
      })
    })
    assert.deepEqual(location, { country: '中国', region: '广东', city: '深圳', isp: '中国联通' })
  })

  it('中文源失败时回退英文源并转中文', async () => {
    const location = await fetchIpLocation('1.2.3.4', async (url) => {
      if (url.includes('ip-api.com')) throw new Error('中文源失败')
      return JSON.stringify({ country: 'CN', region: 'Guangdong', city: "Bao'an", org: 'AS17623 China Unicom Shenzen network' })
    })
    assert.deepEqual(location, { country: '中国', region: '广东', city: '宝安', isp: '中国联通' })
  })

  it('地址信息查询全部失败时返回 null', async () => {
    assert.equal(await fetchIpLocation('1.2.3.4', async () => { throw new Error('失败') }), null)
  })

  it('国家代码映射为中文', () => {
    assert.equal(countryName('CN'), '中国')
    assert.equal(countryName('US'), '美国')
    assert.equal(countryName('XX'), 'XX')
  })

  it('地址信息统一中文化', () => {
    assert.deepEqual(
      localizeLocation({ country: 'CN', region: 'Guangdong', city: 'Shenzhen', isp: 'AS17623 China Unicom network' }),
      { country: '中国', region: '广东', city: '深圳', isp: '中国联通' },
    )
  })
})

describe('IP 存储与接口', () => {
  it('每次采集都存储记录，并查询出当前 IP 与时间段', () => {
    const db = openDatabase(':memory:')
    saveIpRecord(db, '1.1.1.1', '2026-01-01T00:00:00.000Z')
    saveIpRecord(db, '1.1.1.1', '2026-01-01T00:01:00.000Z')
    saveIpRecord(db, '2.2.2.2', '2026-01-01T00:02:00.000Z')

    const data = queryIpData(db)
    assert.equal(data.totalRecords, 3)
    assert.equal(data.currentIp, '2.2.2.2')
    assert.deepEqual(data.periods.map((p) => p.ip), ['1.1.1.1', '2.2.2.2'])
    assert.equal(data.periods[0].endedAt, '2026-01-01T00:02:00.000Z')
    assert.equal(data.periods[1].endedAt, null)
  })

  it('IP 未变化时不重复落库，变化后才新增记录', async () => {
    const db = openDatabase(':memory:')
    let currentIp = '1.1.1.1'
    const fetcher = async (url: string) => url.includes('ip-api.com')
      ? JSON.stringify({ status: 'success', country: 'CN', regionName: '广东', city: '深圳', isp: '联通' })
      : currentIp
    const collector = createIpCollector(db, fetcher)

    await collector.collect()
    await collector.collect()
    assert.equal(db.prepare('SELECT count(*) AS n FROM ip_records').get()?.n, 1)

    currentIp = '2.2.2.2'
    await collector.collect()
    assert.equal(db.prepare('SELECT count(*) AS n FROM ip_records').get()?.n, 2)
    const rows = db.prepare('SELECT ip FROM ip_records ORDER BY id').all() as Array<{ ip: string }>
    assert.deepEqual(rows.map((row) => row.ip), ['1.1.1.1', '2.2.2.2'])
  })

  it('空库返回空数据', () => {
    const data = queryIpData(openDatabase(':memory:'))
    assert.equal(data.totalRecords, 0)
    assert.equal(data.currentIp, null)
    assert.deepEqual(data.periods, [])
  })

  it('只记录变化点时，时段结束时间取下一个 IP 的出现时间', () => {
    const db = openDatabase(':memory:')
    saveIpRecord(db, '1.1.1.1', '2026-11-20T17:43:56.000Z')
    saveIpRecord(db, '2.2.2.2', '2026-11-25T09:50:41.000Z')
    saveIpRecord(db, '3.3.3.3', '2026-12-02T09:46:37.000Z')

    assert.deepEqual(queryIpPage(db, 10).periods, [
      { ip: '1.1.1.1', startedAt: '2026-11-20T17:43:56.000Z', endedAt: '2026-11-25T09:50:41.000Z' },
      { ip: '2.2.2.2', startedAt: '2026-11-25T09:50:41.000Z', endedAt: '2026-12-02T09:46:37.000Z' },
      { ip: '3.3.3.3', startedAt: '2026-12-02T09:46:37.000Z', endedAt: null },
    ])
    assert.deepEqual(queryIpData(db).periods, queryIpPage(db, 10).periods)
  })

  it('限量查询只读取最近记录，时段仍基于全量历史', () => {
    const db = openDatabase(':memory:')
    for (let i = 0; i < 8; i++) {
      saveIpRecord(db, i < 4 ? '1.1.1.1' : '2.2.2.2', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString())
    }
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

    const data = queryIpPage(spyDb, 3)
    assert.equal(data.totalRecords, 8)
    assert.equal(data.currentIp, '2.2.2.2')
    assert.deepEqual(data.records.map((record) => record.id), [6, 7, 8])
    assert.deepEqual(data.periods, [
      { ip: '1.1.1.1', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:04:00.000Z' },
      { ip: '2.2.2.2', startedAt: '2026-01-01T00:04:00.000Z', endedAt: null },
    ])
    assert.ok(statements.some((sql) => sql.includes('LIMIT ?') && sql.includes('ip_records')))
    assert.ok(!statements.includes('SELECT * FROM ip_records ORDER BY recorded_at, id'))
  })

  it('启动时把已有英文地址记录转为中文', () => {
    const db = openDatabase(':memory:')
    saveIpRecord(db, '1.1.1.1', '2026-01-01T00:00:00.000Z', {
      country: 'CN', region: 'Guangdong', city: 'Shenzhen', isp: 'China Unicom network',
    })
    assert.equal(localizeIpRecords(db), 1)
    assert.deepEqual(queryIpData(db).records[0].location, {
      country: '中国', region: '广东', city: '深圳', isp: '中国联通',
    })
    assert.equal(localizeIpRecords(db), 0)
  })

  it('地址信息随记录保存，并为同 IP 的历史记录补齐', () => {
    const db = openDatabase(':memory:')
    saveIpRecord(db, '1.1.1.1', '2026-01-01T00:00:00.000Z')
    const location = { country: 'CN', region: 'Guangdong', city: 'Shenzhen', isp: 'China Unicom' }
    saveIpRecord(db, '1.1.1.1', '2026-01-01T00:01:00.000Z', location)
    fillLocationForIp(db, '1.1.1.1', location)

    const data = queryIpData(db)
    assert.deepEqual(data.records[0].location, location)
    assert.deepEqual(data.records[1].location, location)
  })

  it('IP 接口支持查询与手动采集', async () => {
    const db = openDatabase(':memory:')
    const collector: Collector = {
      collectOne: async (playerId) => ({ playerId, ok: true }),
      collectAll: async () => [],
    }
    const ipCollector: IpCollector = {
      collect: async () => {
        saveIpRecord(db, '9.9.9.9')
        return { ok: true, ip: '9.9.9.9' }
      },
    }
    const app = await buildApp({ db, collector, ipCollector })
    try {
      const before = await app.inject({ method: 'GET', url: '/api/ip/records' })
      assert.equal(before.json().totalRecords, 0)

      const collected = await app.inject({ method: 'POST', url: '/api/ip/collect' })
      assert.equal(collected.json().ip, '9.9.9.9')

      const after = await app.inject({ method: 'GET', url: '/api/ip/records' })
      assert.equal(after.json().totalRecords, 1)
      assert.equal(after.json().currentIp, '9.9.9.9')
      assert.equal(after.json().periods[0].endedAt, null)
    } finally {
      await app.close()
    }
  })
})

describe('IP 采集频率', () => {
  it('默认频率来自配置，可持久化修改', () => {
    const db = openDatabase(':memory:')
    assert.equal(getIpInterval(db), IP_COLLECT_INTERVAL_MINUTES)
    assert.equal(setIpInterval(db, 30), 30)
    assert.equal(getIpInterval(db), 30)
  })

  it('设置接口只接受预设的频率选项', async () => {
    const db = openDatabase(':memory:')
    const collector: Collector = {
      collectOne: async (playerId) => ({ playerId, ok: true }),
      collectAll: async () => [],
    }
    const app = await buildApp({ db, collector })
    try {
      const before = await app.inject({ method: 'GET', url: '/api/ip/settings' })
      assert.equal(before.json().collectIntervalMinutes, IP_COLLECT_INTERVAL_MINUTES)

      const updated = await app.inject({ method: 'PUT', url: '/api/ip/settings', payload: { collectIntervalMinutes: 5 } })
      assert.equal(updated.json().collectIntervalMinutes, 5)

      const after = await app.inject({ method: 'GET', url: '/api/ip/settings' })
      assert.equal(after.json().collectIntervalMinutes, 5)

      const invalid = await app.inject({ method: 'PUT', url: '/api/ip/settings', payload: { collectIntervalMinutes: 7 } })
      assert.equal(invalid.statusCode, 400)
    } finally {
      await app.close()
    }
  })

  it('调整频率后调度器立即使用新间隔', () => {
    const db = openDatabase(':memory:')
    const collector: IpCollector = { collect: async () => ({ ok: true }) }
    const scheduler = createIpScheduler(db, collector)
    assert.equal(scheduler.getIntervalMinutes(), IP_COLLECT_INTERVAL_MINUTES)
    assert.equal(scheduler.setIntervalMinutes(10), 10)
    assert.equal(scheduler.getIntervalMinutes(), 10)
    assert.equal(getIpInterval(db), 10)
  })
})
