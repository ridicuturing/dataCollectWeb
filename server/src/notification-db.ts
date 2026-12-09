import { NOTIFICATION_PROJECTS, type NotificationProject, type NotificationRecord, type NotificationSettings } from '../../shared/notifications'
import type { DB } from './db'

type Row = Record<string, unknown>

export interface NewNotification {
  project: NotificationProject
  title: string
  message: string
  sent: boolean
  error?: string | null
}

function mapRecord(row: Row): NotificationRecord {
  return {
    id: Number(row.id),
    project: String(row.project) as NotificationProject,
    title: String(row.title),
    message: String(row.message),
    sent: Boolean(row.sent),
    error: row.error == null ? null : String(row.error),
    createdAt: String(row.created_at),
  }
}

/** 通知先落库再发送，发送结果随后更新到同一条记录 */
export function saveNotification(db: DB, notification: NewNotification): NotificationRecord {
  const createdAt = new Date().toISOString()
  const result = db.prepare(`
    INSERT INTO notifications (project, title, message, sent, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    notification.project,
    notification.title,
    notification.message,
    notification.sent ? 1 : 0,
    notification.error ?? null,
    createdAt,
  )
  return mapRecord({
    id: Number(result.lastInsertRowid),
    project: notification.project,
    title: notification.title,
    message: notification.message,
    sent: notification.sent ? 1 : 0,
    error: notification.error ?? null,
    created_at: createdAt,
  })
}

export function updateNotificationResult(db: DB, id: number, sent: boolean, error: string | null): void {
  db.prepare('UPDATE notifications SET sent = ?, error = ? WHERE id = ?').run(sent ? 1 : 0, error, id)
}

export function listNotifications(db: DB, limit = 100): NotificationRecord[] {
  const rows = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC, id DESC LIMIT ?').all(limit) as Row[]
  return rows.map(mapRecord)
}

/** 未设置过的子项目默认开启 */
export function getNotificationSettings(db: DB): NotificationSettings {
  const rows = db.prepare('SELECT project, enabled FROM notification_settings').all() as Row[]
  const stored = new Map(rows.map((row) => [String(row.project), Boolean(row.enabled)]))
  return {
    aram: stored.get('aram') ?? true,
    ip: stored.get('ip') ?? true,
  }
}

export function setNotificationEnabled(db: DB, project: NotificationProject, enabled: boolean): NotificationSettings {
  db.prepare(`
    INSERT INTO notification_settings (project, enabled) VALUES (?, ?)
    ON CONFLICT(project) DO UPDATE SET enabled = excluded.enabled
  `).run(project, enabled ? 1 : 0)
  return getNotificationSettings(db)
}

export function countNotifications(db: DB): number {
  return (db.prepare('SELECT COUNT(*) AS count FROM notifications').get() as { count: number }).count
}

export { NOTIFICATION_PROJECTS }
