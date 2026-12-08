import { useState } from 'react'
import './App.css'
import useSubmissions from './hooks/useSubmissions'
import { StatsPanel } from './StatsPanel'
import { SettingsProvider } from './SettingsProvider'
import { AccountPanel } from './AccountPanel'
import { ImportPanel } from './ImportPanel'
import { ProblemListsPanel } from './ProblemListsPanel'
import { ProfilePanel } from './ProfilePanel'
import { BackupPanel } from './BackupPanel'
import { AnalysisPanel } from './AnalysisPanel'
import { ConsultPanel } from './ConsultPanel'
import { KnowledgePanel } from './KnowledgePanel'
import { OnboardingPanel } from './OnboardingPanel'
import { PromptInspectorPanel } from './PromptInspectorPanel'
import { SettingsPanel } from './SettingsPanel'

function App() {
  const { subs, importSubmissions, refresh } = useSubmissions()
  /** 数据被整体清空时自增，用于强制 AccountPanel 重新读库 */
  const [dataVersion, setDataVersion] = useState(0)

  // 备份导入与整体清空都直接改库，因此统一在这里同步界面：
  // 提交统计靠 refresh，账号绑定靠 key 变化触发的重新挂载
  const handleDataChanged = async () => {
    await refresh()
    setDataVersion((current) => current + 1)
  }

  return (
    <section id="center">
      <StatsPanel subs={subs} />
      <SettingsProvider>
        {/* 引导与示例数据横幅只在本机无数据（或仍留有示例数据）时出现 */}
        <OnboardingPanel onDataChanged={handleDataChanged} />

        <AccountPanel
          key={dataVersion}
          subs={subs}
          importSubmissions={importSubmissions}
        />

        <ImportPanel importSubmissions={importSubmissions} />

        <ProblemListsPanel />

        {/* 备份导入会整体改写画像，换 key 让表单重新从库里取一次值 */}
        <ProfilePanel key={`profile-${dataVersion}`} />

        <BackupPanel onDataChanged={handleDataChanged} />

        <AnalysisPanel />

        <ConsultPanel />

        <KnowledgePanel />

        <PromptInspectorPanel />

        <SettingsPanel />
      </SettingsProvider>
    </section>
  )
}

export default App
