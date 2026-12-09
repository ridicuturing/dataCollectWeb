import type { CloudHttpLogRecord, CloudLogRecord } from '../../../shared/cloud'
import { getSnapshot, isCloud } from '../ui/cloud-api'

export interface LogRecord extends CloudLogRecord {}

export interface HttpLogRecord extends CloudHttpLogRecord {}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`/api${path}`)
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(String(payload.error ?? `请求失败 (${response.status})`))
  return payload as unknown as T
}

function withProject(path: string, project: string): string {
  return project === 'all' ? path : `${path}?project=${encodeURIComponent(project)}`
}

export const logsApi = {
  http: (project: string) => isCloud
    ? getSnapshot().then((snapshot) => project === 'all'
        ? snapshot.httpLogs
        : snapshot.httpLogs.filter((item) => item.project === project))
    : request<HttpLogRecord[]>(withProject('/http-logs', project)),
  logs: (category: 'technical' | 'business', project: string) => isCloud
    ? getSnapshot().then((snapshot) => snapshot.logs.filter((item) =>
        item.category === category && (project === 'all' || item.project === project)))
    : request<LogRecord[]>(`${withProject('/logs', project)}${project === 'all' ? '?' : '&'}category=${category}`),
}
