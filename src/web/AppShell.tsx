import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PAGES, hrefOf, routeTitle, type Route } from './routes'
import './shell.css'

type AppShellProps = {
  route: Route
  children: ReactNode
}

/**
 * 应用外壳：桌面端左侧固定导航 + 移动端底部 tab。
 *
 * 导航只有一份 DOM，靠媒体查询切换排布——两份导航会让屏幕阅读器读出两个
 * 同名地标，键盘用户也要多绕一圈。
 */
export function AppShell({ route, children }: AppShellProps) {
  const mainRef = useRef<HTMLElement>(null)
  const isFirstRender = useRef(true)

  useEffect(() => {
    document.title = `${routeTitle(route)} · AI Coach`
  }, [route])

  // 换页后把焦点交给主内容区：键盘与读屏用户不会停留在已经消失的页面上
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }

    mainRef.current?.focus()
  }, [route.page, route.section])

  return (
    <div className="app">
      <a className="skip-link" href="#main">跳到主内容</a>

      <header className="app-header">
        <h1 className="app-title">AI Coach</h1>
        <p className="app-subtitle">竞赛训练的体检与咨询</p>
      </header>

      <nav className="app-nav" aria-label="主导航">
        <ul>
          {PAGES.map((page) => (
            <li key={page.id}>
              <a
                href={hrefOf(page.id, page.id === 'settings' ? route.section : undefined)}
                aria-current={route.page === page.id ? 'page' : undefined}
              >
                {page.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <main id="main" className="app-main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}

type KeepAliveProps = {
  /** 当前路由是否指向这个页面 */
  active: boolean
  children: ReactNode
}

/**
 * 页面保活：访问过的页面保持挂载，只用 `hidden` 隐藏。
 *
 * 体检与咨询都可能正在请求模型，切走再切回不能丢请求、丢草稿、丢「生成中」
 * 状态；而从未访问过的页面不挂载，Prompt 检查器这类重计算面板就不会在首屏
 * 白算一遍。
 */
export function KeepAlive({ active, children }: KeepAliveProps) {
  const [seen, setSeen] = useState(active)

  // 渲染期修正 state：这是 React 认可的「派生 state」写法，
  // 换来的是激活当帧就能挂载，不会多闪一帧空白
  if (active && !seen) {
    setSeen(true)
  }

  if (!active && !seen) {
    return null
  }

  return (
    <div className="page" hidden={!active}>
      {children}
    </div>
  )
}
