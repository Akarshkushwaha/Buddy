import { type KeyboardEvent, useEffect, useState } from 'react'
import type { HotkeyStatus, Settings } from '@shared/types'
import { call } from '../../lib/api'
import { cx, Keys } from '../ui'
import { heldKeys, type Hotkey, keyName, problemWith, readable } from './hotkeys'
import { saveSettings } from './save'
import { SettingRow } from './SettingRow'

/** Shows a shortcut and records a new one: click it, then press the keys. */
export function HotkeyRow({
  hotkey: { id, setting, label, hint },
  settings,
  status,
}: {
  hotkey: Hotkey
  settings: Settings
  status: HotkeyStatus | undefined
}) {
  /** The modifiers held so far, or null when not recording. */
  const [held, setHeld] = useState<string[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const current = settings[setting]
  const recording = held !== null
  useEffect(() => {
    if (!recording) return
    void call('app.recordingKeys', true)
    return () => void call('app.recordingKeys', false)
  }, [recording])
  const taken = status?.accelerator === current && !status.registered

  const record = (event: KeyboardEvent) => {
    if (!held || event.repeat) return
    const modifiers = heldKeys(event)
    // Tab still leaves the field, so nobody gets stuck in it.
    if (event.key === 'Tab' && !modifiers.some((name) => name !== 'Shift')) return
    event.preventDefault()
    if (event.key === 'Escape' && modifiers.length === 0) return setHeld(null)
    const key = keyName(event)
    if (!key) return setHeld(modifiers)
    const accelerator = [...modifiers, key].join('+')
    const reason = problemWith(accelerator, id, settings)
    setProblem(reason)
    setHeld(reason ? [] : null)
    if (reason || accelerator === current) return
    // The new shortcut can only be registered once they are active again.
    void call('app.recordingKeys', false)
    void saveSettings({ [setting]: accelerator })
  }

  return (
    <SettingRow
      label={label}
      hint={
        <>
          {hint}
          {(problem || (taken && !held)) && (
            <span role="alert" className="block text-late">
              {problem ?? `Another app already uses ${readable(current)}, so it does nothing here. Choose different keys.`}
            </span>
          )}
        </>
      }
    >
      {(field) => (
        <button
          id={field}
          type="button"
          aria-label={`${label}: ${readable(current)}. Change`}
          onClick={() => setHeld([])}
          onBlur={() => {
            setHeld(null)
            setProblem(null)
          }}
          onKeyDown={record}
          onKeyUp={(event) => held && setHeld(heldKeys(event))}
          className={cx(
            'handcut flex h-9 w-full items-center justify-between gap-2 border-[1.5px] px-2.5 text-sm',
            held ? 'border-accent bg-paper text-ink-2 ring-[3px] ring-accent/25 outline-none' : 'border-ink-3/50 bg-paper text-ink-3 hover:border-ink-3',
          )}
        >
          {held ? (
            <>
              {held.length > 0 ? <Keys keys={readable(held.join('+'))} /> : 'Press the new keys'}
            </>
          ) : (
            <>
              <Keys keys={readable(current)} />
            </>
          )}
        </button>
      )}
    </SettingRow>
  )
}
