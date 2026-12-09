import type { IpQueryResult } from '../../shared/ip'
import type { PlayerSummary, RatingReport, RatingSample, SnapshotRecord } from '../../shared/types'
import { listLatestRatingReports, listLatestRatings, listPlayersWithLatest, listSnapshots, type DB } from './db'
import { listHttpLogs, type HttpLogRecord } from './http-db'
import { queryIpPage } from './ip-db'
import { listLogs, type LogCategory, type LogRecord } from './log-db'

/** 各数据集的条数，供查询入口做轻量概览 */
export interface AgentOverview {
  players: number
  snapshots: number
  ipRecords: number
  logs: number
  httpLogs: number
}

/** 限制查询条数，非法值回退到默认值并夹紧到上限 */
export function normalizeLimit(value: unknown, defaultValue: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return defaultValue
  return Math.min(max, Math.max(1, Math.trunc(parsed)))
}

/** 用 COUNT 查询条数，不读取实际数据 */
export function getOverview(db: DB): AgentOverview {
  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count
  return {
    players: count('players'),
    snapshots: count('snapshots'),
    ipRecords: count('ip_records'),
    logs: count('logs'),
    httpLogs: count('http_logs'),
  }
}

export function queryPlayers(db: DB): PlayerSummary[] {
  return listPlayersWithLatest(db)
}

export function querySnapshots(db: DB, playerId: string, limit: unknown = 20): SnapshotRecord[] {
  return listSnapshots(db, playerId, normalizeLimit(limit, 20, 100))
}

/** 每个玩家的最新隐藏分，每条只含 playerId/rating/collectedAt */
export function queryRatings(db: DB): RatingSample[] {
  return listLatestRatings(db)
}

/** 定制隐藏分报表：最新分数、源站隐藏分更新时间与采集时间 */
export function queryRatingReports(db: DB): RatingReport[] {
  return listLatestRatingReports(db)
}

/** 时段基于全量历史聚合，records 由 SQL 限量返回最近若干条 */
export function queryIp(db: DB, limit: unknown = 100): IpQueryResult {
  return queryIpPage(db, normalizeLimit(limit, 100, 5000))
}

export function queryLogs(db: DB, category?: LogCategory, project?: string, limit: unknown = 100): LogRecord[] {
  return listLogs(db, category, project, normalizeLimit(limit, 100, 500))
}

export function queryHttpLogs(db: DB, project?: string, limit: unknown = 50): HttpLogRecord[] {
  return listHttpLogs(db, project, normalizeLimit(limit, 50, 500))
}
