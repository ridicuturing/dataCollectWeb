import { useState } from 'react'
import Nav from '../ui/Nav'
import {
  clearAccessKey,
  getAccessKey,
  getSnapshot,
  hasAccessKey,
  isCloud,
  setAccessKey,
} from '../ui/cloud-api'
import { useReveal } from '../ui/useReveal'

export default function LoginPage() {
  const [key, setKey] = useState(() => getAccessKey())
  const [saved, setSaved] = useState(() => hasAccessKey())
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useReveal()

  const submit = async () => {
    if (!key.trim()) return
    setBusy(true)
    setMessage('')
    setAccessKey(key.trim())
    try {
      await getSnapshot()
      setSaved(true)
      setMessage('密钥有效，可以返回首页查看数据。')
    } catch (error) {
      clearAccessKey()
      setSaved(false)
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const signOut = () => {
    clearAccessKey()
    setKey('')
    setSaved(false)
    setMessage('已清除本机保存的密钥。')
  }

  return (
    <div className="page login">
      <Nav />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Platform / Access</span>
          <h1 className="reveal">访问 <em>验证</em></h1>
          <p className="hero-sub reveal">输入访问密钥后即可读取玩家数据，密钥只保存在当前浏览器。</p>
        </section>

        <section className="bento">
          <div className="bezel tile tile-full reveal">
            <div className="bezel-core">
              {!isCloud ? (
                <p className="hint">当前为本地模式，无需密钥。配置 Supabase 环境变量后自动启用访问控制。</p>
              ) : (
                <>
                  <span className="tile-label">Access key</span>
                  <h2>{saved ? '密钥已保存' : '输入访问密钥'}</h2>
                  <input
                    type="password"
                    value={key}
                    placeholder="dcw_..."
                    aria-label="访问密钥"
                    autoComplete="off"
                    onChange={(event) => setKey(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void submit() }}
                  />
                  <button className="cta" type="button" disabled={busy || !key.trim()} onClick={() => void submit()}>
                    {busy ? '验证中…' : saved ? '重新验证' : '验证并保存'}
                  </button>
                  {saved && (
                    <button className="text-button" type="button" onClick={signOut}>清除本机密钥</button>
                  )}
                  {message && <p className="hint">{message}</p>}
                </>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
