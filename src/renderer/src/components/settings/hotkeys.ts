import type { HotkeyId, Settings } from '@shared/types'

export interface Hotkey {
  id: HotkeyId
  setting: 'talkHotkey' | 'dictateHotkey' | 'captureHotkey' | 'openHotkey'
  label: string
  hint: string
}

export const hotkeys: Hotkey[] = [
  { id: 'talk', setting: 'talkHotkey', label: 'Talk to Buddy', hint: 'He listens, does it and answers aloud.' },
  { id: 'dictate', setting: 'dictateHotkey', label: 'Dictate', hint: 'What you say is typed into the app in front.' },
  { id: 'capture', setting: 'captureHotkey', label: 'Type to Buddy', hint: 'For when you cannot speak: a task, a date, a question.' },
  { id: 'open', setting: 'openHotkey', label: 'Open the town', hint: 'Everything you are building, in front of you.' },
]

/** Electron's names for the keys that are not a letter, a digit or F1 to F24. */
const named: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>

/** The modifiers being held, by Electron's names and in the order people write them. */
export const heldKeys = ({ ctrlKey, altKey, shiftKey, metaKey }: KeyPress): string[] =>
  [ctrlKey && 'Ctrl', altKey && 'Alt', shiftKey && 'Shift', metaKey && 'Super'].filter((name) => name !== false)

/** What Electron calls the pressed key, or null for a modifier or a key it has no name for. */
export function keyName({ key, code }: KeyPress): string | null {
  if (/^Numpad\d$/.test(code)) return `num${code.at(-1)}`
  // The letter on the key cap, whatever the layout.
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase()
  // With Ctrl+Alt held, some layouts turn letters into other characters. The position still tells.
  const letter = code.match(/^(?:Key|Digit)(.)$/)?.[1]
  if (letter) return letter
  return /^F\d{1,2}$/.test(code) ? code : (named[code] ?? null)
}

/** Taking one of these over would break it in every other app. */
const needed = ['Ctrl+A', 'Ctrl+C', 'Ctrl+S', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Z', 'Alt+F4']

/** 'Super' is Electron's word for the Windows key. */
export const readable = (accelerator: string) => accelerator.replace('Super', 'Win')

/** Why these keys cannot be the shortcut for `id`, or null when they can. */
export function problemWith(accelerator: string, id: HotkeyId, settings: Settings): string | null {
  if (!/\b(Ctrl|Alt|Super)\+/.test(accelerator)) {
    return 'Add Ctrl, Alt or the Windows key. Without one it would fire while you type.'
  }
  if (needed.includes(accelerator)) return `Other apps need ${accelerator}. Choose different keys.`
  const taken = hotkeys.find((other) => other.id !== id && settings[other.setting] === accelerator)
  return taken ? `${readable(accelerator)} is already the shortcut for "${taken.label}".` : null
}
