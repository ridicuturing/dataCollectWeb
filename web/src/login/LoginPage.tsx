import { useEffect, useState } from 'react'
import Nav from '../ui/Nav'
import { clearSnapshotCache, isCloud, supabase } from '../ui/cloud-api'
import { useReveal } from '../ui/useReveal'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [account, setAccount] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useReveal()

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getUser().then(({ data }) => setAccount(data.user?.email ?? null))
  }, [])

  const submit = async () => {
    if (!supabase || !email.trim()) return
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: new URL('./index.html', window.location.href).toString() },
      })
      setMessage(error ? error.message : '登录链接已发送，请查收邮件后点击完成登录。')
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    clearSnapshotCache()
    setAccount(null)
    setMessage('已退出登录。')
  }

  return (
    <div className="page login">
      <Nav />
      <main>
        <section className="hero">
          <span className="eyebrow reveal">Platform / Access</span>
          <h1 className="reveal">访问 <em>验证</em></h1>
          <p className="hero-sub reveal">玩家数据仅对受邀邮箱开放，登录后才可读取。</p>
        </section>

        <section className="bento">
          <div className="bezel tile tile-full reveal">
            <div className="bezel-core">
              {!isCloud ? (
                <p className="hint">当前为本地模式，无需登录。配置 Supabase 环境变量后自动启用访问控制。</p>
              ) : account ? (
                <>
                  <span className="tile-label">Signed in</span>
                  <h2>{account}</h2>
                  <p className="hint">已登录，可以返回首页查看数据。</p>
                  <button className="cta" type="button" onClick={() => void signOut()}>退出登录</button>
                </>
              ) : (
                <>
                  <span className="tile-label">Email OTP</span>
                  <h2>邮箱验证码登录</h2>
                  <input
                    type="email"
                    value={email}
                    placeholder="your@email.com"
                    aria-label="邮箱地址"
                    onChange={(event) => setEmail(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void submit() }}
                  />
                  <button className="cta" type="button" disabled={busy || !email.trim()} onClick={() => void submit()}>
                    {busy ? '发送中…' : '发送登录链接'}
                  </button>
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
