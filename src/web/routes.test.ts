import { describe, expect, it } from 'vitest'
import { PAGES, SETTINGS_SECTIONS, hrefOf, parseRoute, routeTitle } from './routes'

describe('hash 路由', () => {
  it('空 hash 与未知页面都落到概览', () => {
    expect(parseRoute('')).toEqual({ page: 'overview', section: 'account' })
    expect(parseRoute('#/')).toEqual({ page: 'overview', section: 'account' })
    expect(parseRoute('#/nope')).toEqual({ page: 'overview', section: 'account' })
  })

  it('解析页面与设置分组，未知分组回落到默认分组', () => {
    expect(parseRoute('#/consult')).toEqual({ page: 'consult', section: 'account' })
    expect(parseRoute('#/settings/ai')).toEqual({ page: 'settings', section: 'ai' })
    expect(parseRoute('#/settings/nope')).toEqual({ page: 'settings', section: 'account' })
  })

  it('hrefOf 只在设置页带分组', () => {
    expect(hrefOf('analysis')).toBe('#/analysis')
    expect(hrefOf('settings')).toBe('#/settings')
    expect(hrefOf('settings', 'data')).toBe('#/settings/data')
    expect(hrefOf('lists', 'data')).toBe('#/lists')
  })

  it('每个页面与分组都能往返', () => {
    for (const page of PAGES) {
      expect(parseRoute(hrefOf(page.id)).page).toBe(page.id)
    }

    for (const section of SETTINGS_SECTIONS) {
      expect(parseRoute(hrefOf('settings', section.id)).section).toBe(section.id)
    }
  })

  it('标题带上设置分组名', () => {
    expect(routeTitle(parseRoute('#/lists'))).toBe('题单')
    expect(routeTitle(parseRoute('#/settings/kb'))).toBe('设置 · 知识库')
  })
})
