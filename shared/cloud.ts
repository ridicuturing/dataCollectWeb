import type { IpQueryResult, IpSettings } from './ip'
import type { NotificationRecord, NotificationSettings } from './notifications'
import type { PlayerSummary, RatingReport, RatingSample, ResourceMaps, SnapshotRecord } from './types'

/** 云端前端只读快照：所有敏感数据在登录并通过 RLS 后才返回 */
export interface CloudLogRecord {
  id: number
  project: string
  category: 'technical' | 'business'
  level: 'info' | 'warn' | 'error'
  message: string
  createdAt: string
}

export interface CloudHttpLogRecord {
  id: number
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
  createdAt: string
}

export interface CloudOverview {
  players: number
  snapshots: number
  ipRecords: number
  logs: number
  httpLogs: number
}

export interface CloudSnapshot {
  generatedAt: string
  players: PlayerSummary[]
  ip: IpQueryResult
  logs: CloudLogRecord[]
  httpLogs: CloudHttpLogRecord[]
  notifications: NotificationRecord[]
  notificationSettings: NotificationSettings
  ipSettings: IpSettings
  ratings: RatingSample[]
  ratingReports: RatingReport[]
  resources: ResourceMaps
  overview: CloudOverview
  snapshots: Record<string, SnapshotRecord[]>
}
