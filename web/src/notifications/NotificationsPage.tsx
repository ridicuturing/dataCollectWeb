import { useCallback, useEffect, useState } from 'react'
import { NOTIFICATION_PROJECTS, type NotificationProject, type NotificationRecord, type NotificationSettings } from '../../../shared/notifications'
import Nav from '../ui/Nav'
import { isCloud } from '../ui/cloud-api'
import { useReveal } from '../ui/useReveal'
import { notificationsApi } from './api'

const PROJECT_LABEL: Record<NotificationProject, string> = {
  aram: 'ARAM 隐藏分',
  ip: '公网 IP',
}

function time(value: string): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

export default function NotificationsPage() {
  const [records, setRecords] = useState<NotificationRecord[]>([])
  const [settings, setSettings] = useState<NotificationSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useReveal()

  const load = useCallback(async () => {
    const [list, current] = await Promise.all([notificationsApi.list(), notificationsApi.settings()])
    setRecords(list)
    setSettings(current)
  }, [])

  useEffect(() => {
    void load().catch((e: unknown) => setError(String(e)))
  }, [load])

  const toggle = async (project: NotificationProject, enabled: boolean) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setSettings(await notificationsApi.setEnabled(project, enabled))
      setNotice(`${PROJECT_LABEL[project]} 通知已${enabled ? '开启' : '关闭'}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await notificationsApi.test()
      setNotice(result.sent ? '测试通知已发送' : result.error ? `测试通知发送失败：${result.error}` : '测试通知未发送，请先开启 ARAM 通知')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page notifications">
      <Nav active="notifications" />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Platform / Notifications</span>
          <h1 className="reveal">通知 <em>中心</em></h1>
          <p className="hero-sub reveal">统一管理各子项目的数据变化通知。</p>
        </section>

        {error && <div className="message error reveal">{error}</div>}
        {notice && <div className="message reveal">{notice}</div>}

        <section className="bento">
          {NOTIFICATION_PROJECTS.map((project) => (
            <div className="bezel tile tile-switch reveal" key={project}>
              <div className="bezel-core">
                <span className="tile-label">{project === 'aram' ? 'Subproject / 02' : 'Subproject / 01'}</span>
                <h2>{PROJECT_LABEL[project]}</h2>
                <p>{isCloud ? '云端运行时通过 Webhook 发送通知' : '数据发生变化时发送 Windows 通知'}</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings?.[project] ?? false}
                  aria-label={`${PROJECT_LABEL[project]} 通知开关`}
                  className={`switch ${settings?.[project] ? 'on' : ''}`}
                  disabled={busy || !settings || isCloud}
                  onClick={() => void toggle(project, !settings?.[project])}
                >
                  <span />
                </button>
              </div>
            </div>
          ))}

          <div className="bezel tile tile-test reveal">
            <div className="bezel-core action-core">
              <button className="cta" disabled={busy || isCloud} onClick={() => void test()}>
                {busy ? '处理中…' : '发送测试通知'}
                <span className="cta-icon">↗</span>
              </button>
            </div>
          </div>

          <div className="bezel tile tile-records reveal">
            <div className="bezel-core">
              <span className="tile-label">History · 通知记录</span>
              <h2>通知记录</h2>
              {records.length > 0 ? (
                <div className="record-list">
                  {records.map((record) => (
                    <article className={`record ${record.sent ? '' : 'failed'}`} key={record.id}>
                      <div className="record-top">
                        <span className="record-project">{PROJECT_LABEL[record.project]}</span>
                        <time>{time(record.createdAt)}</time>
                        <span className="record-status">{record.sent ? '已发送' : '发送失败'}</span>
                      </div>
                      <strong>{record.title}</strong>
                      <p>{record.message}</p>
                      {record.error && <small>{record.error}</small>}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="hint">暂无通知记录。</p>
              )}
            </div>
          </div>

          <div className="bezel tile tile-logic reveal">
            <div className="bezel-core">
              <span className="tile-label">How it works · 通知逻辑</span>
              <ol className="logic-steps">
                <li>
                  <span>01</span>
                  <div><strong>触发条件</strong><p>隐藏分快照发生变化、或当前公网 IP 与上次不同，才触发一次通知；数据未变化不通知。</p></div>
                </li>
                <li>
                  <span>02</span>
                  <div><strong>统一开关</strong><p>每个子项目可独立开启或关闭，开关保存在数据库中，修改后立即生效。</p></div>
                </li>
                <li>
                  <span>03</span>
                  <div><strong>发送与记录</strong><p>本地运行时通过 PowerShell 发送 Windows Toast；云端运行时通过 Webhook 发送。无论成功失败，通知内容与发送结果都会记录在此页面。</p></div>
                </li>
              </ol>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
