import assert from 'node:assert/strict'
import { afterEach, it } from 'node:test'
import { request } from '../web/src/home/api'

const originalFetch = globalThis.fetch
let calls: Array<{ url: string; headers: Headers }> = []

function mockFetch(): void {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) })
    return new Response('{}', { status: 200 })
  }) as typeof fetch
}

afterEach(() => {
  globalThis.fetch = originalFetch
  calls = []
})

it('无 body 的请求不发送 Content-Type', async () => {
  mockFetch()
  await request('/players')
  await request('/collect/all', { method: 'POST' })
  await request('/players/1', { method: 'DELETE' })
  assert.equal(calls.length, 3)
  for (const call of calls) assert.equal(call.headers.has('content-type'), false)
})

it('带 body 的请求发送 Content-Type', async () => {
  mockFetch()
  await request('/players', { method: 'POST', body: JSON.stringify({ playerId: 'a#1' }) })
  assert.equal(calls[0].headers.get('content-type'), 'application/json')
})
