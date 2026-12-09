import {
  HTTP_LOG_RETENTION_DAYS,
  LOG_RETENTION_DAYS,
  SNAPSHOT_RETENTION_DAYS,
} from './config'
import type { DB } from './db'

/** 可按子项覆盖的保留期配置，天数 <= 0 表示不清理该项 */
export interface RetentionOptions {
  httpLogDays?: number
  logDays?: number
  snapshotDays?: number
}

export interface RetentionResult {
  httpLogs: number
  logs: number
  snapshots: number
  vacuumed: boolean
}

const TABLES = [
  { key: 'httpLogs' as const, table: 'http_logs', column: 'created_at' },
  { key: 'logs' as const, table: 'logs', column: 'created_at' },
  { key: 'snapshots' as const, table: 'snapshots', column: 'collected_at' },
]

function cutoffIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

/**
 * 清理过期流水数据。
 * 保留“每条请求完整记录”的语义，只删除超过保留期的历史记录，
 * 并在空闲页较多时执行 VACUUM 真正缩小数据库文件。
 */
export function cleanupExpiredData(db: DB, options: RetentionOptions = {}): RetentionResult {
  const daysByKey = {
    httpLogs: options.httpLogDays ?? HTTP_LOG_RETENTION_DAYS,
    logs: options.logDays ?? LOG_RETENTION_DAYS,
    snapshots: options.snapshotDays ?? SNAPSHOT_RETENTION_DAYS,
  }

  const result: RetentionResult = { httpLogs: 0, logs: 0, snapshots: 0, vacuumed: false }

  for (const { key, table, column } of TABLES) {
    const days = daysByKey[key]
    if (!Number.isFinite(days) || days <= 0) continue
    result[key] = Number(db.prepare(`DELETE FROM ${table} WHERE ${column} < ?`).run(cutoffIso(days)).changes)
  }

  const freePagesRow = db.prepare('PRAGMA freelist_count').get() as { freelist_count?: number } | undefined
  const freePages = Number(freePagesRow?.freelist_count ?? 0)
  if (freePages >= 1024) {
    db.exec('VACUUM')
    result.vacuumed = true
  }

  return result
}
