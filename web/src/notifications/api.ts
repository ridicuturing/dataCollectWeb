import type { NotificationProject, NotificationRecord, NotificationSettings } from '../../../shared/notifications'
import { cloudReadOnly, getSnapshot, isCloud } from '../ui/cloud-api'
import { request } from '../ui/request'

export const notificationsApi = {
  list: (limit = 100): Promise<NotificationRecord[]> => isCloud
    ? getSnapshot().then((snapshot) => snapshot.notifications.slice(0, limit))
    : request<NotificationRecord[]>(`/notifications?limit=${limit}`),
  settings: (): Promise<NotificationSettings> => isCloud
    ? getSnapshot().then((snapshot) => snapshot.notificationSettings)
    : request<NotificationSettings>('/notifications/settings'),
  setEnabled: (project: NotificationProject, enabled: boolean): Promise<NotificationSettings> => isCloud
    ? cloudReadOnly('修改通知开关')
    : request<NotificationSettings>('/notifications/settings', {
        method: 'PUT',
        body: JSON.stringify({ project, enabled }),
      }),
  test: (): Promise<{ sent: boolean; error: string | null }> => isCloud
    ? cloudReadOnly('发送测试通知')
    : request<{ sent: boolean; error: string | null }>('/notifications/test', { method: 'POST' }),
}
