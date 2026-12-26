import { useId, useState } from 'react'
import { languages } from '@shared/languages'
import type { Settings } from '@shared/types'
import { call, useAction, useQuery } from '../../lib/api'
import { speak } from '../../lib/speech'
import { Button, Section, Select, Switch, TextButton } from '../ui'
import { settingsPage } from './pages'
import { saveSettings } from './save'
import { SettingRow } from './SettingRow'
import { WordList } from './WordList'

export function TalkPage({ settings }: { settings: Settings }) {
  const ai = useQuery('ai.status', [], ['ai']).data
  const wordsId = useId()
  return (
    <>
      {ai && !ai.speech && (
        <p className="mb-5">
          To understand what you say, Buddy needs a Sarvam or Groq key.{' '}
          <TextButton onClick={() => settingsPage.set('ai')}>Add one</TextButton>
        </p>
      )}
      <Section title="Hey Buddy">
        <WakeWordSwitch settings={settings} />
      </Section>
      <Section title="His voice">
        <Voices settings={settings} sarvam={ai?.providers.sarvam.hasKey ?? false} />
      </Section>
      <Section title="Your words">
        <SettingRow label="Language I speak">
          {(id) => (
            <Select
              id={id}
              value={settings.speechLanguage ?? ''}
              onChange={(event) => void saveSettings({ speechLanguage: event.target.value || null })}
            >
              <option value="">Whichever I speak</option>
              {languages.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </Select>
          )}
        </SettingRow>
        <Switch
          label="Clean up what I dictate"
          hint="Drops the ums, and when you correct yourself keeps only the correction."
          checked={settings.cleanDictation}
          onChange={(cleanDictation) => void saveSettings({ cleanDictation })}
        />
        <div className="py-2.5">
          <label htmlFor={wordsId} className="font-semibold">
            Words to spell right
          </label>
          <p className="mt-0.5 mb-2 text-sm text-ink-2">Names, products and terms he would otherwise guess at.</p>
          <WordList
            id={wordsId}
            words={settings.dictionary}
            placeholder="Priya, Kubernetes"
            onChange={(dictionary) => void saveSettings({ dictionary })}
          />
        </div>
      </Section>
    </>
  )
}

export const WakeWordSwitch = ({ settings }: { settings: Settings }) => (
  <Switch
    label="Come when I say “Hey Buddy”"
    hint="The microphone stays open, and this computer alone listens for his name. No sound leaves it until he hears it."
    checked={settings.wakeWord}
    onChange={(wakeWord) => void saveSettings({ wakeWord })}
  />
)

const voices: { voice: Settings['voice']; sarvamVoice?: Settings['sarvamVoice']; label: string; hint: string }[] = [
  { voice: 'sarvam', sarvamVoice: 'nupur', label: 'Cute and clear', hint: 'From Sarvam. Speaks eleven languages, and uses a little credit for every sentence.' },
  { voice: 'sarvam', sarvamVoice: 'chhavi', label: 'Cute and bright', hint: 'From Sarvam too, a little livelier.' },
  { voice: 'buddy', label: 'The one on this computer', hint: 'English and Hindi. Works without the internet.' },
  { voice: 'windows', label: 'The Windows voice', hint: 'Plain, and easier on a slow computer.' },
]

function Voices({ settings, sarvam }: { settings: Settings; sarvam: boolean }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [play, playing] = useAction(async () => {
    const text = `Hey${settings.name && ` ${settings.name}`}. Two things left today, and the first one takes an hour.`
    setProblem(null)
    try {
      // speak() would hide a failure behind the Windows voice, and here the reason is what matters.
      const clip = await call('speech.speak', text)
      if (!clip) return await speak(text).done
      const url = URL.createObjectURL(new Blob([clip as BlobPart], { type: 'audio/wav' }))
      const audio = new Audio(url)
      audio.onended = () => URL.revokeObjectURL(url)
      await audio.play()
    } catch (error) {
      setProblem((error as Error).message)
    }
  })
  return (
    <fieldset aria-label="His voice">
      {voices.map(({ voice, sarvamVoice = settings.sarvamVoice, label, hint }) => (
        <label key={label} className="flex gap-3 py-2">
          <input
            type="radio"
            name="voice"
            checked={settings.voice === voice && settings.sarvamVoice === sarvamVoice}
            disabled={voice === 'sarvam' && !sarvam}
            onChange={() => {
              setProblem(null)
              void saveSettings({ voice, sarvamVoice })
            }}
            className="mt-0.5 size-4.5 shrink-0 accent-accent"
          />
          <span>
            <span className="font-semibold">{label}</span>
            <span className="block text-sm text-ink-2">
              {hint}
              {voice === 'sarvam' && !sarvam && ' Needs a Sarvam key.'}
            </span>
          </span>
        </label>
      ))}
      <Button className="mt-2" busy={playing} onClick={() => void play()}>
        Let me hear it
      </Button>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-late">
          {problem}
        </p>
      )}
    </fieldset>
  )
}
