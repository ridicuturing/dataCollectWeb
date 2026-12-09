import { networkInterfaces } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 默认玩家编号仅从环境变量注入；公开仓库不得写入真实玩家信息 */
export const DEFAULT_PLAYER_ID = process.env.DEFAULT_PLAYER_ID?.trim() ?? ''

export const PORT = Number(process.env.PORT ?? 47381)
export const HOST = '0.0.0.0'
export const DB_PATH = process.env.DB_PATH ?? 'data.db'
export const COLLECT_INTERVAL_MINUTES = Number(process.env.COLLECT_INTERVAL_MINUTES ?? 60)

/** 数据保留期（天），设为 0 可关闭对应清理 */
export const HTTP_LOG_RETENTION_DAYS = Number(process.env.HTTP_LOG_RETENTION_DAYS ?? 7)
export const LOG_RETENTION_DAYS = Number(process.env.LOG_RETENTION_DAYS ?? 14)
export const SNAPSHOT_RETENTION_DAYS = Number(process.env.SNAPSHOT_RETENTION_DAYS ?? 30)

/** 过期数据清理周期（分钟），默认 6 小时 */
export const RETENTION_INTERVAL_MINUTES = Number(process.env.RETENTION_INTERVAL_MINUTES ?? 360)

/** 公网 IP 采集间隔，默认每分钟一次 */
export const IP_COLLECT_INTERVAL_MINUTES = Number(process.env.IP_COLLECT_INTERVAL_MINUTES ?? 1)

/** 公网 IP 回显服务（返回纯文本 IP），按顺序尝试；由 node:https 直连，不使用代理 */
export const IP_SOURCES = [
  'https://api.ipify.org',
  'https://icanhazip.com',
  'https://ipinfo.io/ip',
]

/** IP 地址归属查询接口，{ip} 为占位符；同样直连、不走代理 */
export const IP_GEO_URL = 'https://ipinfo.io/{ip}/json'

/** 中文地址查询接口（返回中文国家/省市），优先使用 */
export const IP_GEO_URL_ZH = 'http://ip-api.com/json/{ip}?lang=zh-CN&fields=status,country,regionName,city,isp,query'

/** /health 对外公布的主机，默认取本机局域网 IPv4，便于服务注册中心从其他机器访问 */
function localIp(): string {
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) return address.address
    }
  }
  return '127.0.0.1'
}

export const PUBLIC_HOST = process.env.PUBLIC_HOST ?? localIp()

/** 前端构建产物目录，由 vite build 生成 */
export const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/web')
