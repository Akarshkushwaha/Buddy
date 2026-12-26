import type { Settings } from '@shared/types'
import { useQuery } from '../../lib/api'
import { useDraft } from '../projects/InlineText'
import { Select, Switch, TextInput } from '../ui'
import { HotkeyRow } from './HotkeyRow'
import { hotkeys } from './hotkeys'
import { Hours } from './Hours'
import { ProjectsFolder } from './ProjectsFolder'
import { saveSettings } from './save'
import { SettingRow } from './SettingRow'
import { Update } from './Update'

export function YouPage({ settings }: { settings: Settings }) {
  const name = useDraft(settings.name, (text) => saveSettings({ name: text }))
  return (
    <>
      <SettingRow label="What he calls you">{(id) => <TextInput id={id} autoComplete="off" {...name} />}</SettingRow>
      <SettingRow
        label="Your hours"
        hint="Your day is planned at the start and stays inside these hours. At the end he goes through it with you."
      >
        {() => <Hours settings={settings} />}
      </SettingRow>
      <SettingRow label="Look in on me" hint="A short word about what comes next.">
        {(id) => (
          <Select
            id={id}
            value={settings.checkInMin}
            onChange={(event) => void saveSettings({ checkInMin: Number(event.target.value) })}
          >
            <option value={0}>Never</option>
            <option value={60}>Every hour</option>
            <option value={120}>Every 2 hours</option>
            <option value={180}>Every 3 hours</option>
          </Select>
        )}
      </SettingRow>
    </>
  )
}

export function ShortcutsPage({ settings }: { settings: Settings }) {
  const status = useQuery('app.hotkeys', [], ['settings']).data
  return (
    <>
      <p className="mb-2 text-ink-2">These work in every app, even while the town is closed. Here in the town, 1 to 6 open the signs and Esc closes them.</p>
      {hotkeys.map((hotkey) => (
        <HotkeyRow
          key={hotkey.id}
          hotkey={hotkey}
          settings={settings}
          status={status?.find((other) => other.id === hotkey.id)}
        />
      ))}
    </>
  )
}

export const ComputerPage = ({ settings }: { settings: Settings }) => (
  <>
    <Update />
    <Switch
      label="Be there when Windows starts"
      hint="So that he, your reminders and the shortcuts are always around."
      checked={settings.openAtLogin}
      onChange={(openAtLogin) => void saveSettings({ openAtLogin })}
    />
    <SettingRow label="Paper" hint="The town itself always has the light of the hour.">
      {(id) => (
        <Select id={id} value={settings.theme} onChange={(event) => void saveSettings({ theme: event.target.value as Settings['theme'] })}>
          <option value="system">Dark after sunset</option>
          <option value="light">Always light</option>
          <option value="dark">Always dark</option>
        </Select>
      )}
    </SettingRow>
    <div className="py-2.5">
      <p className="font-semibold">Projects folder</p>
      <p className="mt-0.5 mb-2 text-sm text-ink-2">Where your repositories are. He looks here for projects to add.</p>
      <ProjectsFolder root={settings.projectsRoot} />
    </div>
  </>
)
