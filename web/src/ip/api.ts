import type { IpCollectResult, IpQueryResult, IpSettings } from '../../../shared/ip'
import { cloudReadOnly, getSnapshot, isCloud } from '../ui/cloud-api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api/ip${path}`, { ...init, headers })
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(String(payload.error ?? `请求失败 (${response.status})`))
  return payload as unknown as T
}

export const ipApi = {
  records: (): Promise<IpQueryResult> => isCloud
    ? getSnapshot().then((snapshot) => snapshot.ip)
    : request<IpQueryResult>('/records'),
  settings: (): Promise<IpSettings> => isCloud
    ? getSnapshot().then((snapshot) => snapshot.ipSettings)
    : request<IpSettings>('/settings'),
  collect: (): Promise<IpCollectResult> => isCloud
    ? cloudReadOnly('手动采集 IP')
    : request<IpCollectResult>('/collect', { method: 'POST' }),
  setInterval: (minutes: number): Promise<IpSettings> => isCloud
    ? cloudReadOnly('修改 IP 采集频率')
    : request<IpSettings>('/settings', {
        method: 'PUT',
        body: JSON.stringify({ collectIntervalMinutes: minutes }),
      }),
}
