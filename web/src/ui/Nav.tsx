export default function Nav({ active }: { active?: 'home' | 'ip' | 'lol' | 'logs' | 'notifications' | 'login' }) {
  return (
    <header className="nav-pill">
      <a className="nav-brand" href="./index.html">dataCollect<span className="nav-dot" /></a>
      <nav>
        <a className={active === 'home' ? 'active' : ''} href="./index.html">首页</a>
        <a className={active === 'ip' ? 'active' : ''} href="./ip.html">公网 IP</a>
        <a className={active === 'lol' ? 'active' : ''} href="./lol.html">英雄联盟</a>
        <a className={active === 'logs' ? 'active' : ''} href="./logs.html">日志</a>
        <a className={active === 'notifications' ? 'active' : ''} href="./notifications.html">通知</a>
        <a className={active === 'login' ? 'active' : ''} href="./login.html">登录</a>
      </nav>
    </header>
  )
}
