import './App.css'
import useSubmissions from './hooks/useSubmissions'
import { StatsPanel } from './StatsPanel'
import { SettingsProvider } from './SettingsProvider'
import { AccountPanel } from './AccountPanel'
import { ImportPanel } from './ImportPanel'
import { AnalysisPanel } from './AnalysisPanel'
import { SettingsPanel } from './SettingsPanel'

function App() {
  const { subs, importSubmissions } = useSubmissions()

  return (
    <section id="center">
      <StatsPanel subs={subs} />
      <SettingsProvider>
        <AccountPanel subs={subs} importSubmissions={importSubmissions} />

        <ImportPanel importSubmissions={importSubmissions} />

        <AnalysisPanel />

        <SettingsPanel />
      </SettingsProvider>
    </section>
  )
}

export default App
