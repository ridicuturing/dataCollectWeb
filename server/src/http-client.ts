import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { DB } from './db'
import { saveHttpLog } from './http-db'

export interface RawResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

export type RawRequester = (
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string,
) => Promise<RawResponse>

/** 使用 node:http/https 直连，不读取 HTTP_PROXY 等代理环境变量 */
export const directRequest: RawRequester = (url, method, headers, body) =>
  new Promise((resolve, reject) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch (error) {
      reject(error)
      return
    }
    const client = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const req = client(parsed, { method, headers }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }))
    })
    req.setTimeout(15000, () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })

function headersToObject(headers: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  if (!headers) return result
  if (typeof (headers as { forEach?: unknown }).forEach === 'function') {
    ;(headers as { forEach: (callback: (value: string, key: string) => void) => void })
      .forEach((value, key) => { result[key] = value })
    return result
  }
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      if (Array.isArray(pair) && pair.length >= 2) result[String(pair[0])] = String(pair[1])
    }
    return result
  }
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    result[key] = String(value)
  }
  return result
}

function responseHeadersToString(headers: Record<string, string | string[] | undefined>): string {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) result[key] = Array.isArray(value) ? value.join(', ') : value
  }
  return JSON.stringify(result)
}

function responseDigest(body: string): { bytes: number; hash: string } {
  return { bytes: Buffer.byteLength(body), hash: createHash('sha256').update(body).digest('hex') }
}

/** 只有网络失败与非 2xx 属于异常，成功请求不写日志 */
export function isAnomalyStatus(status: number): boolean {
  return status < 200 || status >= 300
}

/** 返回一个 fetch 兼容函数：成功请求直接返回，异常请求完整记录 */
export function createLoggedFetch(db: DB, project: string, raw: RawRequester = directRequest): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = init?.method ?? 'GET'
    const requestHeaders = headersToObject(init?.headers)
    const requestBody = typeof init?.body === 'string' ? init.body : null
    const startedAt = Date.now()

    try {
      const response = await raw(url, method, requestHeaders, requestBody ?? undefined)
      if (isAnomalyStatus(response.status)) {
        const durationMs = Date.now() - startedAt
        const digest = responseDigest(response.body)
        saveHttpLog(db, {
          project, method, url,
          requestHeaders: JSON.stringify(requestHeaders),
          requestBody,
          statusCode: response.status,
          responseHeaders: responseHeadersToString(response.headers),
          responseBody: response.body,
          responseBodyBytes: digest.bytes,
          responseBodyHash: digest.hash,
          durationMs,
          error: null,
        })
      }
      return new Response(response.body, {
        status: response.status,
        headers: response.headers as Record<string, string>,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      saveHttpLog(db, {
        project, method, url,
        requestHeaders: JSON.stringify(requestHeaders),
        requestBody,
        statusCode: null,
        responseHeaders: null,
        responseBody: null,
        responseBodyBytes: 0,
        responseBodyHash: null,
        durationMs: Date.now() - startedAt,
        error: message,
      })
      throw error
    }
  }
}

/** 文本回显服务专用的记录版请求函数 */
export function createLoggedTextFetcher(db: DB, project: string, raw?: RawRequester): (url: string) => Promise<string> {
  const fetcher = createLoggedFetch(db, project, raw)
  return async (url) => {
    const response = await fetcher(url)
    if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`)
    return response.text()
  }
}
