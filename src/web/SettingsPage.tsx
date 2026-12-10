import { useId, useState } from 'react'
import type { Submission } from '../domain/submission'
import { AccountPanel } from './AccountPanel'
import { KeepAlive } from './AppShell'
import { BackupPanel } from './BackupPanel'
import { ImportPanel } from './ImportPanel'
import { KnowledgePanel } from './KnowledgePanel'
import { resetOnboardingDismissed } from './onboarding-storage'
import { PrivacyNote } from './PrivacyNote'
import { ProfilePanel } from './ProfilePanel'
import { PromptInspectorPanel } from './PromptInspectorPanel'
import { SETTINGS_SECTIONS, hrefOf, type SettingsSectionId } from './routes'
import { SettingsPanel } from './SettingsPanel'

type SettingsPageProps = {
  section: SettingsSectionId
  subs: readonly Submission[]
  importSubmissions: (
    batch: Submission[],
  ) => Promise<{ imported: number; overwritten: number }>
  /** 备份导入与整体清空都会直接改库，改完由外部同步界面状态 */
  onDataChanged: () => Promise<void>
  /** 数据被整体改写时自增，用来让表单重新从库里取一次值 */
  dataVersion: number
}

/**
 * 设置页：低频配置与只读资料的归口。
 *
 * 刻意做成二级导航而不是把六张卡片纵向排开——那正是改造前的样子。
 * 分组用 hash 深链（`#/settings/ai`），概览页的快捷入口可以直接指过来。
 */
export function SettingsPage({
  section,
  subs,
  importSubmissions,
  onDataChanged,
  dataVersion,
}: SettingsPageProps) {
  const aboutTitleId = useId()
  const [aboutMessage, setAboutMessage] = useState('')

  return (
    <>
      <nav className="subnav" aria-label="设置分组">
        <ul>
          {SETTINGS_SECTIONS.map((item) => (
            <li key={item.id}>
              <a
                href={hrefOf('settings', item.id)}
                aria-current={section === item.id ? 'page' : undefined}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <KeepAlive active={section === 'account'}>
        <AccountPanel
          key={dataVersion}
          subs={subs}
          importSubmissions={importSubmissions}
        />
        <ProfilePanel key={`profile-${dataVersion}`} />
      </KeepAlive>

      <KeepAlive active={section === 'ai'}>
        <SettingsPanel />
      </KeepAlive>

      <KeepAlive active={section === 'data'}>
        <ImportPanel importSubmissions={importSubmissions} />
        <BackupPanel onDataChanged={onDataChanged} />
      </KeepAlive>

      <KeepAlive active={section === 'kb'}>
        <KnowledgePanel />
      </KeepAlive>

      <KeepAlive active={section === 'diagnostics'}>
        <PromptInspectorPanel />

        <section className="settings-section" aria-labelledby={aboutTitleId}>
          <h2 id={aboutTitleId}>关于与隐私</h2>
          <PrivacyNote />
          <div className="settings-actions">
            <button
              type="button"
              className="settings-secondary"
              onClick={() => {
                resetOnboardingDismissed()
                setAboutMessage('新手引导已重新打开；本机已有数据时它不会显示，可先清空数据再查看。')
              }}
            >
              重新显示新手引导
            </button>
          </div>
          {aboutMessage !== '' && (
            <p className="settings-status" data-kind="success" role="status" aria-live="polite">
              {aboutMessage}
            </p>
          )}
        </section>
      </KeepAlive>
    </>
  )
}
