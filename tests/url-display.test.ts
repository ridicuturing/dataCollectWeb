import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { decodeUrlForDisplay } from '../web/src/logs/url'

describe('日志 URL 中文显示', () => {
  it('百分号编码的中文还原为原文', () => {
    const url = new URL('https://api.aramkit.cn/rating')
    url.searchParams.set('gameName', 'fixture')
    url.searchParams.set('tagLine', '00001')
    assert.equal(
      decodeUrlForDisplay(url.toString()),
      'https://api.aramkit.cn/rating?gameName=fixture&tagLine=00001',
    )
  })

  it('未编码的中文 URL 保持不变', () => {
    const url = 'https://api.aramkit.cn/rating?gameName=fixture&tagLine=00001'
    assert.equal(decodeUrlForDisplay(url), url)
  })

  it('畸形百分号编码不抛错并保留原样', () => {
    const url = 'https://example.com/?q=%E4%B8%A'
    assert.equal(decodeUrlForDisplay(url), url)
  })
})
