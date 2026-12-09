import { useEffect, useState } from 'react'
import type { IpQueryResult } from '../../../shared/ip'
import type { PlayerSummary } from '../../../shared/types'
import Nav from '../ui/Nav'
import RatingCards from '../ui/RatingCards'
import { useReveal } from '../ui/useReveal'
import { homeApi } from './api'

function time(value: string): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

export default function HomePage() {
  const [ip, setIp] = useState<IpQueryResult | null>(null)
  const [players, setPlayers] = useState<PlayerSummary[]>([])

  useReveal()

  useEffect(() => {
    void homeApi.ipRecords().then(setIp).catch(() => setIp(null))
    void homeApi.players().then(setPlayers).catch(() => setPlayers([]))
  }, [])

  const currentPeriod = ip?.periods.find((period) => period.endedAt === null) ?? null

  return (
    <div className="page home">
      <Nav active="home" />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Data Collection Platform · 数据收集平台</span>
          <h1 className="reveal">让每一份数据，都有自己的<em>位置。</em></h1>
          <p className="hero-sub reveal">子项目定时采集，首页一览概要与入口。</p>
        </section>

        <section className="bento">
          <div className="bezel tile tile-overview-ip reveal">
            <div className="bezel-core">
              <span className="tile-index">Overview / 公网 IP</span>
              <h2>最新公网 IP</h2>
              <div className="overview-ip">{ip?.currentIp ?? '—'}</div>
              <div className="overview-since">
                {currentPeriod ? `自 ${time(currentPeriod.startedAt)} 使用至今` : '暂无使用记录'}
              </div>
            </div>
          </div>

          <div className="bezel tile tile-overview-rating reveal">
            <div className="bezel-core">
              <span className="tile-index">Overview / 隐藏分</span>
              <h2>最新两位玩家趋势</h2>
              <RatingCards players={players.slice(0, 2)} compact />
            </div>
          </div>

          <a className="bezel tile tile-feature reveal" href="./ip.html">
            <div className="bezel-core tile-inner">
              <span className="tile-index">01 / Subproject</span>
              <h2>公网 IP 记录</h2>
              <p>直连查询本地公网 IP，按频率采样并合并使用时间段。</p>
              <div className="tile-foot">
                <span>频率可调 · 时间段展示</span>
                <span className="arrow-circle">↗</span>
              </div>
            </div>
          </a>

          <a className="bezel tile tile-entry-lol reveal" href="./lol.html">
            <div className="bezel-core tile-inner">
              <span className="tile-index">02 / Subproject</span>
              <h2>ARAM 隐藏分</h2>
              <p>隐藏分、源站更新时间与历史趋势，一页尽览。</p>
              <div className="tile-foot">
                <span>定时采集 · 趋势图</span>
                <span className="arrow-circle">↗</span>
              </div>
            </div>
          </a>

          <a className="bezel tile tile-logs reveal" href="./logs.html">
            <div className="bezel-core tile-inner">
              <span className="tile-index">Platform / Logs</span>
              <h2>日志中心</h2>
              <p>技术日志与业务日志，以及每次外部请求的完整记录。</p>
              <div className="tile-foot">
                <span>HTTP 记录 · 技术 / 业务日志</span>
                <span className="arrow-circle">↗</span>
              </div>
            </div>
          </a>

          <a className="bezel tile tile-entry-notifications reveal" href="./notifications.html">
            <div className="bezel-core tile-inner">
              <span className="tile-index">Platform / Notifications</span>
              <h2>通知中心</h2>
              <p>查看数据变化通知，按子项目设置开关。</p>
              <div className="tile-foot">
                <span>通知记录 · 统一开关</span>
                <span className="arrow-circle">↗</span>
              </div>
            </div>
          </a>

          <div className="bezel tile tile-note reveal">
            <div className="bezel-core note-inner">
              <div>
                <span className="tile-index">Independent by design</span>
                <h3>每个子项目，都有独立页面</h3>
              </div>
              <p>首页汇总关键数据与入口；公网 IP、英雄联盟与日志各自成页，共用同一套浅色结构化设计。</p>
            </div>
          </div>
        </section>

        <footer className="footnote">
          <span>dataCollect · 数据收集平台</span>
          <span>首页看概要，子项目看详情 · <a href="./login.html">访问验证</a></span>
        </footer>
      </main>
    </div>
  )
}
