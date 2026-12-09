import type { DB } from './db'

export type LogCategory = 'technical' | 'business'
export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEntry {
  project: string
  category: LogCategory
  level: LogLevel
  message: string
}

export interface LogRecord extends LogEntry {
  id: number
  createdAt: string
}

type Row = Record<string, unknown>

export function saveLog(db: DB, entry: LogEntry): void {
  db.prepare(`
    INSERT INTO logs (project, category, level, message, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(entry.project, entry.category, entry.level, entry.message, new Date().toISOString())
}

export function listLogs(db: DB, category?: LogCategory, project?: string, limit = 100): LogRecord[] {
  const conditions: string[] = []
  const params: Array<string | number> = []
  if (category) { conditions.push('category = ?'); params.push(category) }
  if (project) { conditions.push('project = ?'); params.push(project) }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = db.prepare(`SELECT * FROM logs ${where} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(...params, limit) as Row[]
  return rows.map((row) => ({
    id: Number(row.id),
    project: String(row.project),
    category: String(row.category) as LogCategory,
    level: String(row.level) as LogLevel,
    message: String(row.message),
    createdAt: String(row.created_at),
  }))
}
