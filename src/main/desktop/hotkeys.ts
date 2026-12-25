import { globalShortcut } from 'electron'
import type { HotkeyId, HotkeyStatus, Settings } from '@shared/types'
import { testing } from './env'

let status: HotkeyStatus[] = []

function register(accelerator: string, action: () => void): boolean {
  if (testing) return true
  try {
    return globalShortcut.register(accelerator, action)
  } catch (error) {
    // Not a shortcut Electron understands. Settings shows it as not working.
    console.error(`The shortcut "${accelerator}" is not valid:`, error)
    return false
  }
}

function unregister(accelerator: string): void {
  if (!testing) globalShortcut.unregister(accelerator)
}

/** Replaces the current shortcuts. Escape, held during dictation, is left alone. */
export function applyHotkeys(settings: Settings, actions: Record<HotkeyId, (accelerator: string) => void>): void {
  // Nothing can be registered while shortcuts are suspended, and a saved choice ends that anyway.
  suspendHotkeys(false)
  for (const { accelerator, registered } of status) if (registered) unregister(accelerator)
  const wanted: Record<HotkeyId, string> = {
    dictate: settings.dictateHotkey,
    talk: settings.talkHotkey,
    capture: settings.captureHotkey,
    open: settings.openHotkey,
  }
  status = (Object.entries(wanted) as [HotkeyId, string][]).map(([id, accelerator]) => ({
    id,
    accelerator,
    registered: register(accelerator, () => actions[id](accelerator)),
  }))
}

/** Lets the user press a combination that is already a shortcut while they choose a new one. */
export function suspendHotkeys(on: boolean): void {
  if (!testing) globalShortcut.setSuspended(on)
}

export const hotkeyStatus = (): HotkeyStatus[] => status

/** Takes Escape away from other apps while there is something to cancel, and gives it back with null. */
export function onEscape(cancel: (() => void) | null): void {
  unregister('Escape')
  if (cancel) register('Escape', cancel)
}
