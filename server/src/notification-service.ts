import { NOTIFICATION_PAGES, type NotificationProject, type NotificationRecord } from '../../shared/notifications'
import { PORT, PUBLIC_HOST } from './config'
import type { DB } from './db'
import { getNotificationSettings, saveNotification, updateNotificationResult } from './notification-db'
import { logBusiness } from './logger'
import { sendWindowsNotification } from './windows-notifier'

/** 可注入的通知发送函数，第三个参数为点击通知后跳转的网址 */
export type NotificationSender = (title: string, message: string, url: string) => Promise<void>

export interface NotificationService {
  notify(project: NotificationProject, title: string, message: string): Promise<NotificationRecord | null>
}

export function createNotificationService(
  db: DB,
  sender: NotificationSender = sendWindowsNotification,
): NotificationService {
  return {
    async notify(project, title, message) {
      // 关闭开关的子项目不记录也不发送
      if (!getNotificationSettings(db)[project]) return null

      const record = saveNotification(db, { project, title, message, sent: false })
      const url = `http://${PUBLIC_HOST}:${PORT}/${NOTIFICATION_PAGES[project]}`
      try {
        await sender(title, message, url)
        updateNotificationResult(db, record.id, true, null)
        logBusiness('notifications', `通知已发送：${title}`)
        return { ...record, sent: true, error: null }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        updateNotificationResult(db, record.id, false, reason)
        logBusiness('notifications', `通知发送失败：${reason}`)
        return { ...record, sent: false, error: reason }
      }
    },
  }
}
