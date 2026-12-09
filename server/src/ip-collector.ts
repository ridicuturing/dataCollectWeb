import { localizeLocation, type IpCollectResult, type IpLocation } from '../../shared/ip'
import { IP_GEO_URL, IP_GEO_URL_ZH, IP_SOURCES } from './config'
import type { DB } from './db'
import { createLoggedTextFetcher } from './http-client'
import { fillLocationForIp, saveIpRecord } from './ip-db'
import { log, logBusiness } from './logger'
import type { NotificationService } from './notification-service'

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6 = /^[0-9a-fA-F:]+$/

export function parseIp(text: string): string {
  const ip = text.trim()
  if (IPV4.test(ip)) {
    if (ip.split('.').some((part) => Number(part) > 255)) throw new Error(`非法公网 IP：${ip}`)
    return ip
  }
  if (IPV6.test(ip) && ip.includes(':')) return ip
  throw new Error(`非法公网 IP：${text.trim()}`)
}

/** 可注入的记录版请求函数，便于测试 */
export type IpFetcher = (url: string) => Promise<string>

/** 按顺序尝试多个回显服务，全部失败才抛错 */
export async function fetchPublicIp(fetcher: IpFetcher): Promise<string> {
  let lastError: unknown
  for (const url of IP_SOURCES) {
    try {
      return parseIp(await fetcher(url))
    } catch (error) {
      lastError = error
      log('warn', `公网 IP 查询失败（${url}）：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('公网 IP 查询失败')
}

interface IpApiResponse {
  status?: string
  country?: string
  regionName?: string
  city?: string
  isp?: string
}

interface IpInfoResponse {
  country?: string
  region?: string
  city?: string
  org?: string
}

/** 优先用中文源，失败回退英文源；结果统一转为中文 */
export async function fetchIpLocation(ip: string, fetcher: IpFetcher): Promise<IpLocation | null> {
  try {
    const json = JSON.parse(await fetcher(IP_GEO_URL_ZH.replace('{ip}', ip))) as IpApiResponse
    if (json.status === 'success') {
      return localizeLocation({
        country: json.country ?? '',
        region: json.regionName ?? '',
        city: json.city ?? '',
        isp: json.isp ?? '',
      })
    }
  } catch (error) {
    log('warn', `中文地址查询失败（${ip}），尝试备用源：${error instanceof Error ? error.message : String(error)}`)
  }

  try {
    const json = JSON.parse(await fetcher(IP_GEO_URL.replace('{ip}', ip))) as IpInfoResponse
    return localizeLocation({
      country: json.country ?? '',
      region: json.region ?? '',
      city: json.city ?? '',
      isp: json.org ?? '',
    })
  } catch (error) {
    log('warn', `公网 IP 地址信息查询失败（${ip}）：${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

export interface IpCollector {
  collect(): Promise<IpCollectResult>
}

export function createIpCollector(
  db: DB,
  fetcher: IpFetcher = createLoggedTextFetcher(db, 'ip'),
  notifier?: NotificationService,
): IpCollector {
  async function collect(): Promise<IpCollectResult> {
    try {
      const previous = db.prepare('SELECT ip FROM ip_records ORDER BY recorded_at DESC, id DESC LIMIT 1').get() as { ip: string } | undefined
      const ip = await fetchPublicIp(fetcher)
      const location = await fetchIpLocation(ip, fetcher)
      if (previous && previous.ip === ip) {
        // IP 未变化时不重复落库；仅补齐可能缺失的地址信息
        if (location) fillLocationForIp(db, ip, location)
        return { ok: true, ip, location }
      }
      saveIpRecord(db, ip, undefined, location)
      if (location) fillLocationForIp(db, ip, location)
      const where = location ? ` · ${location.country} ${location.region} ${location.city}` : ''
      logBusiness('ip', `公网 IP 记录成功：${ip}${where}`)
      if (previous) {
        await notifier?.notify('ip', '公网 IP 变化', `${previous.ip} → ${ip}${where}`)
      }
      return { ok: true, ip, location }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logBusiness('ip', `公网 IP 记录失败：${message}`)
      return { ok: false, error: message }
    }
  }
  return { collect }
}
