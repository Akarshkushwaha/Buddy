import type { ProviderId, Settings } from '@shared/types'
import { useQuery } from '../../lib/api'
import { useDraft } from '../projects/InlineText'
import { Section, Select, TextInput } from '../ui'
import { type Provider, ProviderKey, providers } from './ProviderKey'
import { saveSettings } from './save'
import { SettingRow } from './SettingRow'

export function AiPage({ settings }: { settings: Settings }) {
  const status = useQuery('ai.status', [], ['ai', 'settings']).data
  if (!status) return null
  const active = providers.find((provider) => provider.id === status.active)
  return (
    <>
      <div>
        <p className="mb-2 text-ink-2">
          To answer, plan or sort something, Buddy sends the provider your words and the tasks, projects, notes and memories that
          belong to it, and for suggested tasks also the README, latest commits and TODO comments. What you say to him goes to
          Sarvam to be written down, or to Groq without a Sarvam key, and his Sarvam voice gets the words he says. Your keys are stored encrypted on this computer.
        </p>
        <SettingRow
          label="Who answers first"
          hint={
            active ? `Right now ${active.name} does. If it cannot, the next one with a key steps in.` : 'Nobody yet. Add a key below.'
          }
        >
          {(id) => (
            <Select
              id={id}
              value={settings.provider}
              onChange={(event) => void saveSettings({ provider: event.target.value as ProviderId | 'auto' })}
            >
              <option value="auto">Choose for me</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                  {!status.providers[provider.id].hasKey && ' (no key)'}
                </option>
              ))}
            </Select>
          )}
        </SettingRow>
      </div>
      {providers.map((provider) => (
        <Section key={provider.id} title={provider.name}>
          <p className="text-sm text-ink-2">{provider.about}</p>
          <ProviderKey provider={provider} hasKey={status.providers[provider.id].hasKey} />
          <Model provider={provider} settings={settings} />
        </Section>
      ))}
    </>
  )
}

function Model({ provider: { id }, settings }: { provider: Provider; settings: Settings }) {
  const model = useDraft(settings.models[id], async (name) =>
    // An empty field means 'never mind', not 'no model'.
    name === '' ? false : saveSettings({ models: { ...settings.models, [id]: name } }),
  )
  return (
    <SettingRow label="Model">
      {(field) => <TextInput id={field} spellCheck={false} className="font-mono text-sm" {...model} />}
    </SettingRow>
  )
}
