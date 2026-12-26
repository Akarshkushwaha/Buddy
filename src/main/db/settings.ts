import type { ProviderId, Settings } from '@shared/types'
import { changed } from '../bus'
import { all, one, run, transaction } from './index'

export const defaultSettings: Settings = {
  name: '',
  onboarded: false,
  dayStart: '09:00',
  dayEnd: '21:00',
  checkInMin: 120,
  projectsRoot: null,
  watchActivity: true,
  ignoredApps: [],
  provider: 'auto',
  models: {
    sarvam: 'sarvam-105b',
    groq: 'openai/gpt-oss-120b',
    gemini: 'gemini-flash-lite-latest',
    anthropic: 'claude-opus-5-6',
  },
  dictateHotkey: 'Ctrl+Alt+D',
  talkHotkey: 'Ctrl+Alt+J',
  captureHotkey: 'Ctrl+Alt+Q',
  openHotkey: 'Ctrl+Alt+R',
  cleanDictation: true,
  dictionary: [],
  speechLanguage: 'en',
  speakReplies: false,
  voice: 'buddy',
  sarvamVoice: 'nupur',
  wakeWord: false,
  useScreen: false,
  openAtLogin: false,
  theme: 'system',
}

export function getSettings(): Settings {
  const saved = Object.fromEntries(
    all<{ key: string; value: string }>('SELECT key, value FROM settings').map((row) => [row.key, JSON.parse(row.value)]),
  ) as Partial<Settings>
  return { ...defaultSettings, ...saved, models: { ...defaultSettings.models, ...saved.models } }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  transaction(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || !(key in defaultSettings)) continue
      run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, JSON.stringify(value))
    }
  })
  changed('settings')
  return getSettings()
}

interface Cipher {
  encrypt: (text: string) => string
  decrypt: (text: string) => string
}

let cipher: Cipher | null = null

/** The app passes Windows' own key storage; without a cipher no key can be saved. */
export function useCipher(next: Cipher): void {
  cipher = next
}

export function getKey(provider: ProviderId): string | null {
  const row = one<{ value: string }>('SELECT value FROM secrets WHERE key = ?', provider)
  if (!row || !cipher) return null
  try {
    return cipher.decrypt(row.value)
  } catch {
    // Encrypted by another Windows account or machine: treat it as missing so the user can enter it again.
    return null
  }
}

export function setKey(provider: ProviderId, key: string): void {
  const clean = key.trim()
  if (!clean) run('DELETE FROM secrets WHERE key = ?', provider)
  else if (!cipher) throw new Error('Windows key storage is not available, so the key cannot be saved safely.')
  else run('INSERT OR REPLACE INTO secrets (key, value) VALUES (?, ?)', provider, cipher.encrypt(clean))
  changed('ai')
}
