import type { DB } from './db'

export interface HttpLogEntry {
  project: string
  method: string
  url: string
  requestHeaders: string | null
  requestBody: string | null
  statusCode: number | null
  responseHeaders: string | null
  responseBody: string | null
  responseBodyBytes: number
  responseBodyHash: string | null
  durationMs: number
  error: string | null
}

export interface HttpLogRecord extends HttpLogEntry {
  id: number
  createdAt: string
}

type Row = Record<string, unknown>

export function saveHttpLog(db: DB, entry: HttpLogEntry): void {
  db.prepare(`
    INSERT INTO http_logs (project, method, url, request_headers, request_body, status_code,
      response_headers, response_body, response_body_bytes, response_body_hash,
      duration_ms, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.project, entry.method, entry.url,
    entry.requestHeaders, entry.requestBody, entry.statusCode,
    entry.responseHeaders, entry.responseBody, entry.responseBodyBytes, entry.responseBodyHash,
    entry.durationMs, entry.error,
    new Date().toISOString(),
  )
}

function mapRow(row: Row): HttpLogRecord {
  return {
    id: Number(row.id),
    project: String(row.project),
    method: String(row.method),
    url: String(row.url),
    requestHeaders: row.request_headers == null ? null : String(row.request_headers),
    requestBody: row.request_body == null ? null : String(row.request_body),
    statusCode: row.status_code == null ? null : Number(row.status_code),
    responseHeaders: row.response_headers == null ? null : String(row.response_headers),
    responseBody: row.response_body == null ? null : String(row.response_body),
    responseBodyBytes: Number(row.response_body_bytes ?? 0),
    responseBodyHash: row.response_body_hash == null ? null : String(row.response_body_hash),
    durationMs: Number(row.duration_ms),
    error: row.error == null ? null : String(row.error),
    createdAt: String(row.created_at),
  }
}

export function listHttpLogs(db: DB, project?: string, limit = 50): HttpLogRecord[] {
  const rows = (project
    ? db.prepare('SELECT * FROM http_logs WHERE project = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(project, limit)
    : db.prepare('SELECT * FROM http_logs ORDER BY created_at DESC, id DESC LIMIT ?').all(limit)) as Row[]
  return rows.map(mapRow)
}
