import { type ReactNode, useEffect } from 'react'
import type { AiStatus, Settings } from '@shared/types'
import { AiPage } from '../components/settings/AiPage'
import { AppsPage } from '../components/settings/AppsPage'
import { LogPage } from '../components/settings/LogPage'
import { MemoryPage } from '../components/settings/MemoryPage'
import { ComputerPage, ShortcutsPage, YouPage } from '../components/settings/OtherPages'
import { type SettingsPage, settingsPage } from '../components/settings/pages'
import { PrivacyPage } from '../components/settings/PrivacyPage'
import { providers } from '../components/settings/ProviderKey'
import { TalkPage } from '../components/settings/TalkPage'
import { UpdateNews } from '../components/settings/Update'
import { readable } from '../components/settings/hotkeys'
import { Page } from '../components/sheet/Sheet'
import { useQuery } from '../lib/api'

interface Entry {
  id: SettingsPage
  label: string
  /** How it stands now, so that most questions are answered without opening the page. */
  now: (settings: Settings, ai: AiStatus | undefined) => string
  Content: (props: { settings: Settings }) => ReactNode
}

const entries: Entry[] = [
  {
    id: 'talk',
    label: 'Talking to him',
    now: ({ wakeWord, voice, talkHotkey }) =>
      `${wakeWord ? 'Comes when you say “Hey Buddy”' : `Waits for ${readable(talkHotkey)} or a click`}, speaks with ${{ sarvam: 'his Sarvam', buddy: 'his own', windows: 'the Windows' }[voice]} voice`,
    Content: TalkPage,
  },
  {
    id: 'apps',
    label: 'Using your apps',
    now: ({ useScreen }) => (useScreen ? 'May click and type for you' : 'Keeps his hands off'),
    Content: AppsPage,
  },
  {
    id: 'log',
    label: 'What we talked about',
    now: () => 'Your words, his answers and what he did',
    Content: LogPage,
  },
  {
    id: 'memory',
    label: 'What he remembers',
    now: () => 'Facts about you that stay true',
    Content: MemoryPage,
  },
  {
    id: 'you',
    label: 'You and your day',
    now: ({ name, dayStart, dayEnd }) => `${name ? `${name}, ` : ''}${dayStart} to ${dayEnd}`,
    Content: YouPage,
  },
  {
    id: 'ai',
    label: 'AI keys',
    now: (_, ai) => {
      const active = providers.find(({ id }) => id === ai?.active)
      return active ? `${active.name} answers` : 'None yet, so he cannot think along'
    },
    Content: AiPage,
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    now: ({ talkHotkey, openHotkey }) => `Talk ${readable(talkHotkey)}, town ${readable(openHotkey)}`,
    Content: ShortcutsPage,
  },
  {
    id: 'privacy',
    label: 'Your time and privacy',
    now: ({ watchActivity }) => (watchActivity ? 'Writes down which app is in front' : 'Writes nothing down'),
    Content: PrivacyPage,
  },
  {
    id: 'computer',
    label: 'This computer',
    now: ({ openAtLogin }) => (openAtLogin ? 'Starts with Windows' : 'Starts when you open it'),
    Content: ComputerPage,
  },
]

export function SettingsView() {
  const settings = useQuery('settings.get', [], ['settings']).data
  const ai = useQuery('ai.status', [], ['ai', 'settings']).data
  const page = settingsPage.use()
  const open = entries.find(({ id }) => id === page)
  // The next visit starts at the list again.
  useEffect(() => () => settingsPage.set(null), [])
  if (!settings) return null
  if (open) {
    return (
      <Page key={open.id} title={open.label} back={{ label: 'All settings', go: () => settingsPage.set(null) }}>
        <open.Content settings={settings} />
      </Page>
    )
  }
  return (
    <Page title="Settings">
      <UpdateNews />
      <ul>
        {entries.map(({ id, label, now }) => (
          <li key={id}>
            <button type="button" onClick={() => settingsPage.set(id)} className="group/entry w-full border-b border-line py-2.5 text-left">
              <span className="voice block text-lg underline-offset-4 group-hover/entry:underline">{label}</span>
              <span className="block text-sm text-ink-2">{now(settings, ai)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Page>
  )
}
