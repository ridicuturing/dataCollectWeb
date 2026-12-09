/** 通知所属子项目 */
export type NotificationProject = 'aram' | 'ip'

/** 各子项目的通知开关 */
export type NotificationSettings = Record<NotificationProject, boolean>

/** 一条通知记录 */
export interface NotificationRecord {
  id: number
  project: NotificationProject
  title: string
  message: string
  /** Windows 通知是否发送成功 */
  sent: boolean
  error: string | null
  createdAt: string
}

/** 默认开启通知的子项目 */
export const NOTIFICATION_PROJECTS: NotificationProject[] = ['aram', 'ip']

/** 通知点击后跳转的本平台页面 */
export const NOTIFICATION_PAGES: Record<NotificationProject, string> = {
  aram: 'lol.html',
  ip: 'ip.html',
}

export function isNotificationProject(value: unknown): value is NotificationProject {
  return value === 'aram' || value === 'ip'
}
