import { useEffect, useState } from 'react'

/**
 * hash 路由。
 *
 * 刻意不引入路由库：全站只有 5 个页面 + 设置页的 5 个分组，`#/page/section`
 * 已经够用，而且链接是原生 `<a href>`——键盘、右键新标签、浏览器前进后退
 * 都不需要额外代码。
 */

export const PAGES = [
  { id: 'overview', label: '概览' },
  { id: 'analysis', label: '体检' },
  { id: 'consult', label: '咨询' },
  { id: 'lists', label: '题单' },
  { id: 'settings', label: '设置' },
] as const

export type PageId = (typeof PAGES)[number]['id']

export const SETTINGS_SECTIONS = [
  { id: 'account', label: '账号与画像' },
  { id: 'ai', label: 'AI 配置' },
  { id: 'data', label: '数据' },
  { id: 'kb', label: '知识库' },
  { id: 'diagnostics', label: '诊断' },
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

export type Route = {
  page: PageId
  /** 只有设置页用到；其它页面恒为默认值 */
  section: SettingsSectionId
}

const DEFAULT_PAGE: PageId = 'overview'
const DEFAULT_SECTION: SettingsSectionId = 'account'

const PAGE_IDS = new Set<string>(PAGES.map((page) => page.id))
const SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((section) => section.id))

export function parseRoute(hash: string): Route {
  const [rawPage, rawSection] = hash.replace(/^#\/?/, '').split('/')
  const page = PAGE_IDS.has(rawPage) ? (rawPage as PageId) : DEFAULT_PAGE
  const section = SECTION_IDS.has(rawSection)
    ? (rawSection as SettingsSectionId)
    : DEFAULT_SECTION

  return { page, section }
}

export function hrefOf(page: PageId, section?: SettingsSectionId): string {
  return page === 'settings' && section !== undefined
    ? `#/settings/${section}`
    : `#/${page}`
}

function readRoute(): Route {
  return typeof window === 'undefined'
    ? { page: DEFAULT_PAGE, section: DEFAULT_SECTION }
    : parseRoute(window.location.hash)
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(readRoute)

  useEffect(() => {
    const sync = () => setRoute(readRoute())

    window.addEventListener('hashchange', sync)

    return () => window.removeEventListener('hashchange', sync)
  }, [])

  return route
}

/** 页面标题：给 document.title 与主导航的 aria-label 用 */
export function routeTitle(route: Route): string {
  const page = PAGES.find((item) => item.id === route.page)

  if (route.page !== 'settings') {
    return page?.label ?? ''
  }

  const section = SETTINGS_SECTIONS.find((item) => item.id === route.section)

  return section === undefined ? '设置' : `设置 · ${section.label}`
}
