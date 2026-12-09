import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildPlayerPageUrl, parsePlayerId } from '../shared/player'
import { buildRatingUrl, createCollector, fetchRating } from '../server/src/collector'
import { addPlayer, listPlayersWithLatest, listSnapshots, openDatabase } from '../server/src/db'
import type { RatingData } from '../shared/types'

const sample: RatingData = {
  gameName: 'fixture',
  tagLine: '00001',
  platformId: 'NJ100',
  rating: 1795,
  ratingType: 0,
  marginOfError: 54,
  remoteLastMatchTime: '2026-11-18T05:11:39.301Z',
  matches: [],
  performanceScore: 58,
  performanceComment: ['表现平稳'],
}

function fakeFetch(body: unknown, status = 200): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) as typeof fetch
}

describe('玩家编号解析', () => {
  it('按第一个 # 拆分为名称和 Tag', () => {
    assert.deepEqual(parsePlayerId('fixture#00001'), { gameName: 'fixture', tagLine: '00001' })
  })

  it('拒绝非法格式', () => {
    assert.throws(() => parsePlayerId('fixture'))
    assert.throws(() => parsePlayerId('#00001'))
    assert.throws(() => parsePlayerId('name#'))
  })

  it('玩家页面链接正确编码名称与 Tag', () => {
    assert.equal(
      buildPlayerPageUrl('fixture', '00001'),
      'https://aramkit.cn/zh-CN/rating?gameName=fixture&tagLine=00001',
    )
  })
})

describe('采集请求', () => {
  it('正确编码玩家名称与 Tag', () => {
    assert.equal(
      buildRatingUrl('fixture', '00001'),
      'https://api.aramkit.cn/rating?gameName=fixture&tagLine=00001',
    )
  })

  it('成功时返回数据', async () => {
    const data = await fetchRating('fixture', '00001', fakeFetch({ code: 200, message: '', data: sample }))
    assert.equal(data.rating, 1795)
  })

  it('携带浏览器请求头（站点需校验来源）', async () => {
    let seenHeaders: Record<string, string> = {}
    const withCapture = (async (_url: unknown, init?: RequestInit) => {
      seenHeaders = (init?.headers ?? {}) as Record<string, string>
      return new Response(JSON.stringify({ code: 200, message: '', data: sample }), { status: 200 })
    }) as typeof fetch
    await fetchRating('a', '1', withCapture)
    const headers = new Headers(seenHeaders)
    assert.equal(headers.get('Origin'), 'https://aramkit.cn')
    assert.match(headers.get('User-Agent') ?? '', /Mozilla\/5\.0/)
  })

  it('接口错误码时抛出错误信息', async () => {
    await assert.rejects(
      fetchRating('a', '1', fakeFetch({ code: 400, message: '未找到召唤师', data: null })),
      /未找到召唤师/,
    )
  })

  it('HTTP 失败时抛出状态', async () => {
    await assert.rejects(fetchRating('a', '1', fakeFetch({}, 500)), /HTTP 500/)
  })

  it('重复采集不产生重复快照', async () => {
    const db = openDatabase(':memory:')
    const collector = createCollector(db, fakeFetch({ code: 200, message: '', data: sample }))
    const first = await collector.collectOne('fixture#00001')
    const second = await collector.collectOne('fixture#00001')
    assert.equal(first.saved, true)
    assert.equal(second.saved, false)
    assert.equal(listSnapshots(db, 'fixture#00001').length, 1)
  })

  it('成功与失败的采集都记录最后采集时间和结果', async () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    const success = await createCollector(db, fakeFetch({ code: 200, message: '', data: sample })).collectOne('a#1')
    assert.equal(success.ok, true)
    const okStatus = listPlayersWithLatest(db)[0].lastCollect
    assert.equal(okStatus?.ok, true)
    assert.equal(okStatus?.error, null)
    assert.ok(okStatus?.collectedAt)
    assert.equal(okStatus?.lastSuccessAt, okStatus?.collectedAt)

    const failingFetch = (async () => { throw new Error('未找到召唤师') }) as typeof fetch
    const failed = await createCollector(db, failingFetch).collectOne('a#1')
    assert.equal(failed.ok, false)
    assert.equal(failed.error, '未找到召唤师')
    const failedStatus = listPlayersWithLatest(db)[0].lastCollect
    assert.equal(failedStatus?.ok, false)
    assert.equal(failedStatus?.error, '未找到召唤师')
    assert.ok(failedStatus?.collectedAt)
    assert.equal(failedStatus?.lastSuccessAt, okStatus?.collectedAt)
  })
})
