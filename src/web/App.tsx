import { useState } from 'react'
import './App.css'
import { AnalysisPanel } from './AnalysisPanel'
import { AppShell, KeepAlive } from './AppShell'
import { ConsultPanel } from './ConsultPanel'
import { OnboardingPanel } from './OnboardingPanel'
import { OverviewPanel } from './OverviewPanel'
import { ProblemListsPanel } from './ProblemListsPanel'
import { SettingsPage } from './SettingsPage'
import { SettingsProvider } from './SettingsProvider'
import useSubmissions from './hooks/useSubmissions'
import { useRoute } from './routes'

function App() {
  const { subs, importSubmissions, refresh } = useSubmissions()
  /** 数据被整体清空时自增，用于强制账号与画像表单重新读库 */
  const [dataVersion, setDataVersion] = useState(0)
  const route = useRoute()

  // 备份导入与整体清空都直接改库，因此统一在这里同步界面：
  // 提交统计靠 refresh，账号绑定与画像靠 key 变化触发的重新挂载
  const handleDataChanged = async () => {
    await refresh()
    setDataVersion((current) => current + 1)
  }

  return (
    <SettingsProvider>
      <AppShell route={route}>
        {/* 引导只在概览页出现；示例数据横幅只要本机还留着示例数据就始终可见 */}
        <OnboardingPanel
          onDataChanged={handleDataChanged}
          showGuide={route.page === 'overview'}
        />

        <KeepAlive active={route.page === 'overview'}>
          <OverviewPanel subs={subs} />
        </KeepAlive>

        <KeepAlive active={route.page === 'analysis'}>
          <AnalysisPanel />
        </KeepAlive>

        <KeepAlive active={route.page === 'consult'}>
          <ConsultPanel />
        </KeepAlive>

        <KeepAlive active={route.page === 'lists'}>
          <ProblemListsPanel />
        </KeepAlive>

        <KeepAlive active={route.page === 'settings'}>
          <SettingsPage
            section={route.section}
            subs={subs}
            importSubmissions={importSubmissions}
            onDataChanged={handleDataChanged}
            dataVersion={dataVersion}
          />
        </KeepAlive>
      </AppShell>
    </SettingsProvider>
  )
}

export default App
