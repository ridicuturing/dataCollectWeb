import { buildPlayerPageUrl } from '../../../shared/player'
import type { PlayerSummary, RatingUpdateSource } from '../../../shared/types'
import TrendChart from './TrendChart'
import './rating.css'

function fullTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}

/** 说明隐藏分更新时间的来源：源站结算，还是本地采集时发现分数变化 */
function updateSourceLabel(source: RatingUpdateSource | null): string {
  if (source === 'remote') return '源站结算时间'
  if (source === 'collected') return '本地采集时间'
  return '暂无数据'
}

function deltaArrow(delta: number): string {
  if (delta > 0) return 'M6 2 11 9H1Z'
  if (delta < 0) return 'M6 10 1 3h10Z'
  return 'M2 5.5h8v1H2Z'
}

export default function RatingCards({ players, compact = false }: { players: PlayerSummary[]; compact?: boolean }) {
  return (
    <div className={compact ? 'rating-list compact' : 'rating-list'}>
      {players.map((player) => (
        <article className="rating-item" key={player.id}>
          <div className="rating-item-top">
            <div>
              <a
                className="rating-player"
                href={buildPlayerPageUrl(player.gameName, player.tagLine)}
                target="_blank"
                rel="noreferrer"
                title="在 ARAMKit 查看该玩家"
              >
                {player.playerId}
              </a>
              <div className="rating-score-line">
                <span className="rating-score">{player.latestRating ?? '—'}</span>
                {player.ratingDelta !== null && (
                  <span
                    className={`rating-change ${player.ratingDelta > 0 ? 'up' : player.ratingDelta < 0 ? 'down' : 'flat'}`}
                    title={`上次 ${player.previousRating}`}
                  >
                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d={deltaArrow(player.ratingDelta)} fill="currentColor" /></svg>
                    {Math.abs(player.ratingDelta)}
                  </span>
                )}
              </div>
              <span className="rating-score-label">
                隐藏分{player.previousRating !== null ? ` · 上次 ${player.previousRating}` : ''}
              </span>
            </div>
            <div className="rating-updated">
              <span>隐藏分更新时间</span>
              <strong>{fullTime(player.ratingUpdatedAt)}</strong>
              <small>{updateSourceLabel(player.ratingUpdatedFrom)}</small>
            </div>
          </div>
          <div className="rating-collect">
            {player.lastCollect ? (
              <>
                <span className={`collect-dot ${player.lastCollect.ok ? 'ok' : 'failed'}`} aria-hidden="true" />
                <span
                  className={player.lastCollect.ok ? '' : 'collect-failed'}
                  title={`最近一次尝试 ${fullTime(player.lastCollect.collectedAt)}`}
                >
                  {player.lastCollect.ok ? '采集成功' : '采集失败'}
                </span>
                <span className="collect-label">最后成功采集</span>
                <time dateTime={player.lastCollect.lastSuccessAt ?? undefined}>
                  {fullTime(player.lastCollect.lastSuccessAt)}
                </time>
                {player.lastCollect.error && <span className="collect-error" title={player.lastCollect.error}>{player.lastCollect.error}</span>}
              </>
            ) : (
              <span className="collect-empty">暂无采集记录</span>
            )}
          </div>
          <TrendChart points={player.trend} compact={compact} />
        </article>
      ))}
      {players.length === 0 && <p className="hint">暂无已配置的玩家数据。</p>}
    </div>
  )
}
