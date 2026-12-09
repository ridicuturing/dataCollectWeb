import { useCallback, useEffect, useState } from 'react'
import { countryName, IP_INTERVAL_OPTIONS, type IpPeriod, type IpQueryResult, type IpSettings } from '../../../shared/ip'
import Nav from '../ui/Nav'
import { isCloud } from '../ui/cloud-api'
import { useReveal } from '../ui/useReveal'
import { ipApi } from './api'

function label(minutes: number): string {
  return minutes >= 60 ? `${minutes / 60} 小时` : `${minutes} 分钟`
}

function fmt(value: string | null): string {
  if (!value) return '至今'
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

/** 把一段的起止时间换算成使用时长，按整数天展示；结束时间为 null 时算到当前时刻 */
function durationText(startedAt: string, endedAt: string | null): string {
  const start = new Date(startedAt).getTime()
  const end = endedAt === null ? Date.now() : new Date(endedAt).getTime()
  const ms = end - start
  if (!Number.isFinite(ms) || ms <= 0) return '不足 1 小时'
  const hours = ms / 3_600_000
  if (hours < 1) return '不足 1 小时'
  if (hours < 24) return `${Math.round(hours)} 小时`
  return `${Math.round(ms / 86_400_000)} 天`
}

export default function IpPage() {
  const [data, setData] = useState<IpQueryResult | null>(null)
  const [settings, setSettings] = useState<IpSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useReveal()

  const load = useCallback(async () => {
    const [records, current] = await Promise.all([ipApi.records(), ipApi.settings()])
    setData(records)
    setSettings(current)
  }, [])

  useEffect(() => {
    void load().catch((e: unknown) => setError(String(e)))
  }, [load])

  const changeInterval = async (minutes: number) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setSettings(await ipApi.setInterval(minutes))
      setNotice(`采集频率已设为 ${label(minutes)}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const collect = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await ipApi.collect()
      setNotice(result.ok ? `已记录公网 IP：${result.ip}` : `采集失败：${result.error}`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const currentLocation = data?.records[data.records.length - 1]?.location ?? null

  const locationText = (ip: string): string => {
    const location = data?.records.find((record) => record.ip === ip && record.location)?.location
    if (!location) return ''
    return [countryName(location.country), location.region, location.city].filter(Boolean).join(' · ')
  }

  return (
    <div className="page ip">
      <Nav active="ip" />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Subproject / 01 · Public IP</span>
          <h1 className="reveal">公网 IP <em>记录</em></h1>
          <p className="hero-sub reveal">直连记录公网 IP，按频率采样并合并使用时间段。</p>
        </section>

        {error && <div className="message error reveal">{error}</div>}
        {notice && <div className="message reveal">{notice}</div>}

        <section className="bento">
          <div className="bezel tile tile-current reveal">
            <div className="bezel-core">
              <span className="tile-label">当前公网 IP</span>
              <div className="ip-value">{data?.currentIp ?? '—'}</div>
              {currentLocation && (
                <div className="ip-location">
                  {[countryName(currentLocation.country), currentLocation.region, currentLocation.city].filter(Boolean).join(' · ')}
                  {currentLocation.isp && <span className="ip-isp">{currentLocation.isp}</span>}
                </div>
              )}
              <span className="live"><span className="live-dot" />{isCloud ? '云端定时采集' : '自动采集中'}</span>
            </div>
          </div>

          <div className="bezel tile tile-frequency reveal">
            <div className="bezel-core">
              <span className="tile-label">采集频率</span>
              <div className="freq-options">
                {IP_INTERVAL_OPTIONS.map((minutes) => (
                  <button
                    key={minutes}
                    className={`freq-btn ${settings?.collectIntervalMinutes === minutes ? 'active' : ''}`}
                    disabled={busy || isCloud}
                    onClick={() => void changeInterval(minutes)}
                  >
                    {label(minutes)}
                  </button>
                ))}
              </div>
              <p className="hint">{isCloud ? '云端频率由 Workflow 的 cron 决定' : '修改后立即生效，无需重启服务'}</p>
            </div>
          </div>

          <div className="bezel tile tile-action reveal">
            <div className="bezel-core action-core">
              <button className="cta" disabled={busy || isCloud} onClick={() => void collect()}>
                {busy ? '处理中…' : '立即采集'}
                <span className="cta-icon">↗</span>
              </button>
            </div>
          </div>

          <div className="bezel tile tile-stats reveal">
            <div className="bezel-core stats-row">
              <div><span>记录条数</span><strong>{data?.totalRecords ?? 0}</strong></div>
              <div><span>IP 段数</span><strong>{data?.periods.length ?? 0}</strong></div>
            </div>
          </div>

          <div className="bezel tile tile-periods reveal">
            <div className="bezel-core">
              <h2>IP 使用时间段</h2>
              {data && data.periods.length > 0 ? (
                <div className="period-list">
                  {[...data.periods].reverse().map((period: IpPeriod, index) => (
                    <div className="period" key={`${period.ip}-${period.startedAt}-${index}`}>
                      <div>
                        <div className="period-ip">{period.ip}</div>
                        <div className="period-range">{fmt(period.startedAt)} → {fmt(period.endedAt)}</div>
                        {locationText(period.ip) && <div className="period-location">{locationText(period.ip)}</div>}
                      </div>
                      <span className={`period-badge ${period.endedAt === null ? 'current' : ''}`}>
                        {period.endedAt === null
                          ? `使用中 · ${durationText(period.startedAt, null)}`
                          : `使用 ${durationText(period.startedAt, period.endedAt)}`}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="hint">暂无记录，服务启动后会自动采集。</p>
              )}
            </div>
          </div>

          <div className="bezel tile tile-logic reveal">
            <div className="bezel-core">
              <span className="tile-label">How it works · 数据抓取逻辑</span>
              <h2>一条 IP 记录是怎么来的</h2>
              <ol className="logic-steps">
                <li>
                  <span>01</span>
                  <div><strong>直连获取公网 IP</strong><p>通过 node:https 依次请求 api.ipify.org、icanhazip.com、ipinfo.io/ip，不使用系统代理；任一服务成功即返回。</p></div>
                </li>
                <li>
                  <span>02</span>
                  <div><strong>查询地址归属</strong><p>拿到 IP 后优先直连 ip-api.com 获取中文地址，失败时回退 ipinfo.io 并转为中文；查询失败不影响 IP 记录，并会为同一 IP 的历史记录补齐。</p></div>
                </li>
                <li>
                  <span>03</span>
                  <div><strong>按频率检查，只在变化时落库</strong><p>{isCloud ? '云端由 GitHub Actions 每小时检查一次，记录的是采集任务的出口 IP。' : '按上方选择的频率（1 / 5 / 10 / 30 / 60 分钟）检查公网 IP。'}IP 未变化不重复记录，只有变化时才写入一条记录，因此记录条数等于 IP 变化次数。</p></div>
                </li>
                <li>
                  <span>04</span>
                  <div><strong>合并使用时间段</strong><p>以变化点分段：一段的结束时间取下一个 IP 首次被观测到的时间；正在使用的一段显示「使用中 · 已用天数」，其余各段显示实际使用天数（取整数）。</p></div>
                </li>
              </ol>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
