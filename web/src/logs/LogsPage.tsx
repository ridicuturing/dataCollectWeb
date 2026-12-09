import { useCallback, useEffect, useState } from 'react'
import Nav from '../ui/Nav'
import { useReveal } from '../ui/useReveal'
import { logsApi, type HttpLogRecord, type LogRecord } from './api'
import { decodeUrlForDisplay } from './url'

type Tab = 'http' | 'technical' | 'business'

function fmt(value: string): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function pretty(value: string | null): string {
  if (!value) return '（无）'
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

export default function LogsPage() {
  const [tab, setTab] = useState<Tab>('http')
  const [project, setProject] = useState('all')
  const [httpLogs, setHttpLogs] = useState<HttpLogRecord[]>([])
  const [logs, setLogs] = useState<LogRecord[]>([])
  const [expanded, setExpanded] = useState<number | null>(null)
  const [error, setError] = useState('')

  useReveal()

  const load = useCallback(async () => {
    setError('')
    try {
      if (tab === 'http') {
        setHttpLogs(await logsApi.http(project))
      } else {
        setLogs(await logsApi.logs(tab, project))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [tab, project])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="page logs">
      <Nav active="logs" />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Platform / Logs</span>
          <h1 className="reveal">日志 <em>中心</em></h1>
          <p className="hero-sub reveal">集中查看各子项目的技术日志、业务日志与 HTTP 记录。</p>
        </section>

        <section className="bento">
          <div className="bezel tile tile-main reveal">
            <div className="bezel-core">
              <div className="toolbar">
                <div className="tabs">
                  <button className={tab === 'http' ? 'active' : ''} onClick={() => { setTab('http'); setExpanded(null) }}>HTTP 记录</button>
                  <button className={tab === 'technical' ? 'active' : ''} onClick={() => { setTab('technical'); setExpanded(null) }}>技术日志</button>
                  <button className={tab === 'business' ? 'active' : ''} onClick={() => { setTab('business'); setExpanded(null) }}>业务日志</button>
                </div>
                <div className="tools">
                  <select value={project} onChange={(event) => { setProject(event.target.value); setExpanded(null) }}>
                    <option value="all">全部子项目</option>
                    <option value="aram">ARAM 隐藏分</option>
                    <option value="ip">公网 IP</option>
                    <option value="system">系统</option>
                    <option value="notifications">通知</option>
                  </select>
                  <button className="refresh" onClick={() => void load()}>刷新</button>
                </div>
              </div>

              {error && <div className="message">{error}</div>}

              {tab === 'http' ? (
                <div className="log-list">
                  {httpLogs.length > 0 ? httpLogs.map((item) => (
                    <div className="log-item" key={item.id}>
                      <button className="log-row" onClick={() => setExpanded(expanded === item.id ? null : item.id)}>
                        <span className="log-time">{fmt(item.createdAt)}</span>
                        <span className="pill project">{item.project}</span>
                        <span className="pill method">{item.method}</span>
                        <span className="log-url">{decodeUrlForDisplay(item.url)}</span>
                        <span className={`pill status ${item.error ? 'fail' : item.statusCode && item.statusCode < 400 ? 'ok' : 'fail'}`}>
                          {item.error ? 'ERROR' : item.statusCode ?? '—'}
                        </span>
                        <span className="log-duration">{item.durationMs}ms</span>
                      </button>
                      {expanded === item.id && (
                        <div className="detail">
                          <div className="detail-grid">
                            <div><h4>请求头</h4><pre>{pretty(item.requestHeaders)}</pre></div>
                            <div><h4>请求体</h4><pre>{pretty(item.requestBody)}</pre></div>
                            <div><h4>响应头</h4><pre>{pretty(item.responseHeaders)}</pre></div>
                            <div>
                              <h4>响应体</h4>
                              <pre>{item.responseBody
                                ? pretty(item.responseBody)
                                : `摘要记录 · ${item.responseBodyBytes} 字节${item.responseBodyHash ? ` · sha256 ${item.responseBodyHash.slice(0, 12)}` : ''}`}</pre>
                            </div>
                          </div>
                          {item.error && <p className="detail-error">错误：{item.error}</p>}
                        </div>
                      )}
                    </div>
                  )) : <p className="hint">暂无 HTTP 记录。</p>}
                </div>
              ) : (
                <div className="log-list">
                  {logs.length > 0 ? logs.map((item) => (
                    <div className="log-row static" key={item.id}>
                      <span className="log-time">{fmt(item.createdAt)}</span>
                      <span className="pill project">{item.project}</span>
                      <span className={`pill level ${item.level}`}>{item.level}</span>
                      <span className="log-message">{item.message}</span>
                    </div>
                  )) : <p className="hint">暂无日志。</p>}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
