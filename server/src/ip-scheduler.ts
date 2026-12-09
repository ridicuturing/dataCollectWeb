import type { DB } from './db'
import type { IpCollector } from './ip-collector'
import { getIpInterval, setIpInterval } from './ip-db'
import { logBusiness } from './logger'

export interface IpScheduler {
  start(): void
  getIntervalMinutes(): number
  setIntervalMinutes(minutes: number): number
}

/** 管理公网 IP 的定时采集；调整频率时立即重建定时器，无需重启服务 */
export function createIpScheduler(db: DB, collector: IpCollector): IpScheduler {
  let timer: NodeJS.Timeout | null = null
  let minutes = getIpInterval(db)

  function schedule(): void {
    if (timer) clearInterval(timer)
    timer = setInterval(() => void collector.collect(), minutes * 60 * 1000)
    timer.unref()
  }

  return {
    start() {
      void collector.collect()
      schedule()
      logBusiness('ip', `公网 IP 自动采集已启动，间隔 ${minutes} 分钟`)
    },
    getIntervalMinutes: () => minutes,
    setIntervalMinutes(value: number) {
      minutes = setIpInterval(db, value)
      schedule()
      logBusiness('ip', `公网 IP 采集间隔已调整为 ${minutes} 分钟`)
      return minutes
    },
  }
}
