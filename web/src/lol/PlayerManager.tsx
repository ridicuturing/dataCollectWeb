import { useRef, useState } from 'react'
import type { PlayerSummary } from '../../../shared/types'
import { isCloud } from '../ui/cloud-api'
import { lolApi } from './api'

interface PlayerManagerProps {
  players: PlayerSummary[]
  onChanged: () => Promise<void>
}

function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
}

function TrashIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
}

interface RowProps {
  player: PlayerSummary
  disabled: boolean
  onRename: (id: number, playerId: string) => Promise<void>
  onRemove: (id: number) => Promise<void>
}

function PlayerRow({ player, disabled, onRename, onRemove }: RowProps) {
  const [draft, setDraft] = useState(player.playerId)
  const cancelled = useRef(false)

  async function commit() {
    const value = draft.trim()
    if (!value) {
      setDraft(player.playerId)
      return
    }
    if (value !== player.playerId) await onRename(player.id, value)
  }

  return (
    <li className="manager-row">
      <input
        type="text"
        value={draft}
        aria-label={`修改 ${player.playerId}`}
        disabled={disabled || isCloud}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (cancelled.current) {
            cancelled.current = false
            setDraft(player.playerId)
            return
          }
          void commit()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            cancelled.current = true
            event.currentTarget.blur()
          }
        }}
      />
      <button type="button" className="icon-button danger" title="删除用户" aria-label={`删除 ${player.playerId}`} disabled={disabled} onClick={() => void onRemove(player.id)}>
        <TrashIcon />
      </button>
    </li>
  )
}

export default function PlayerManager({ players, onChanged }: PlayerManagerProps) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      await onChanged()
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="bezel tile tile-full reveal">
      <div className="bezel-core">
        <span className="tile-label">Manage · 用户管理</span>
        <h2>配置采集用户</h2>
        {isCloud && <p className="hint">云端只读：玩家列表由仓库 Secrets 中的 PLAYER_IDS 配置，下一次采集后生效。</p>}
        <div className="manager-add">
          <input
            type="text"
            value={draft}
            placeholder="名称#Tag"
            aria-label="新用户编号"
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && draft.trim() && !busy) {
                void run(async () => {
                  await lolApi.addPlayer(draft.trim())
                  setDraft('')
                })
              }
            }}
          />
          <button
            type="button"
            className="icon-button"
            title="新增用户"
            aria-label="新增用户"
            disabled={busy || !draft.trim()}
            onClick={() => void run(async () => {
              await lolApi.addPlayer(draft.trim())
              setDraft('')
            })}
          >
            <PlusIcon />
          </button>
        </div>
        {error && <div className="message error">{error}</div>}
        {players.length ? (
          <ul className="manager-list">
            {players.map((player) => (
              <PlayerRow
                key={`${player.id}-${player.playerId}`}
                player={player}
                disabled={busy}
                onRename={(id, playerId) => run(async () => { await lolApi.renamePlayer(id, playerId) })}
                onRemove={(id) => {
                  if (!window.confirm('删除用户会同时清除历史数据，确定删除？')) return Promise.resolve()
                  return run(async () => { await lolApi.removePlayer(id) })
                }}
              />
            ))}
          </ul>
        ) : <p className="manager-empty">暂无用户，添加后会自动采集。</p>}
      </div>
    </section>
  )
}
