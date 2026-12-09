import { useCallback, useEffect, useState } from 'react'
import type { PlayerSummary } from '../../../shared/types'
import Nav from '../ui/Nav'
import { isCloud } from '../ui/cloud-api'
import RatingCards from '../ui/RatingCards'
import { useReveal } from '../ui/useReveal'
import { lolApi } from './api'
import PlayerManager from './PlayerManager'

export default function LolPage() {
  const [players, setPlayers] = useState<PlayerSummary[]>([])
  const [error, setError] = useState('')

  useReveal()

  const load = useCallback(async () => {
    setPlayers(await lolApi.listPlayers())
  }, [])

  useEffect(() => {
    void load().catch((e: unknown) => setError(String(e)))
  }, [load])

  return (
    <div className="page lol">
      <Nav active="lol" />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Subproject / 02 · ARAM</span>
          <h1 className="reveal">ARAM 隐藏分</h1>
          <p className="hero-sub reveal">隐藏分与源站更新时间，按时间顺序的历史趋势。</p>
        </section>

        {error && <div className="message error reveal">{error}</div>}

        <section className="bento">
          <div className="bezel tile tile-full reveal">
            <div className="bezel-core">
              <span className="tile-label">Latest · 最新隐藏分</span>
              <RatingCards players={players} />
            </div>
          </div>

          <div className="bezel tile tile-full reveal">
            <div className="bezel-core">
              <span className="tile-label">How it works · 数据抓取逻辑</span>
              <h2>一条隐藏分记录是怎么来的</h2>
              <ol className="logic-steps">
                <li>
                  <span>01</span>
                  <div><strong>数据来源</strong><p>请求 ARAMKit 的隐藏分接口，按「名称#Tag」读取对应玩家数据，仅异常请求记录到 HTTP 日志。</p></div>
                </li>
                <li>
                  <span>02</span>
                  <div><strong>采集频率</strong><p>{isCloud ? '云端由 GitHub Actions 每小时采集一次，数据写入 Supabase 后生成只读快照。' : '默认每 1 小时自动采集一次，可通过 COLLECT_INTERVAL_MINUTES 环境变量调整。'}</p></div>
                </li>
                <li>
                  <span>03</span>
                  <div><strong>处理方式</strong><p>每次采集都记录一个隐藏分采样点；完整快照仅在数据变化时保存。隐藏分更新时间取源站结算对局时间，源站结算时间没变却出现分数变化时，改取发现该变化的采集时间。</p></div>
                </li>
                <li>
                  <span>04</span>
                  <div><strong>展示规则</strong><p>展示最新隐藏分、与上次不同分数对比、隐藏分更新时间及其来源（源站结算或本地采集）、最后成功采集时间与成功状态；趋势图取最近 20 个不同分数，每个分数取最早采集时间，悬停可查看数值与日期。</p></div>
                </li>
              </ol>
            </div>
          </div>

          <PlayerManager players={players} onChanged={load} />
        </section>
      </main>
    </div>
  )
}
