import assert from 'node:assert/strict'
import { it } from 'node:test'
import { getResources } from '../server/src/resources'

it('将原站资源转换为带图标地址的映射', async () => {
  const fakeFetch = (async (input: unknown) => {
    const url = String(input)
    const name = url.includes('champions') ? 'champions' : url.includes('augments') ? 'augments' : url.includes('summoner-spells') ? 'summoners' : 'items'
    return new Response(JSON.stringify({ 5: { name: `名称-${name}`, title: `本名-${name}`, icon: `assets/${name}/5.webp` } }), { status: 200 })
  }) as typeof fetch

  const resources = await getResources(fakeFetch)
  assert.equal(resources.champions['5'].name, '名称-champions')
  assert.equal(resources.champions['5'].title, '本名-champions')
  assert.match(resources.champions['5'].icon, /^https:\/\/data\.aramkit\.cn\/assets\/champions\/5\.webp$/)
  assert.equal(resources.augments['5'].name, '名称-augments')
  assert.equal(resources.items['5'].name, '名称-items')
  assert.equal(resources.summoners['5'].name, '名称-summoners')
})
