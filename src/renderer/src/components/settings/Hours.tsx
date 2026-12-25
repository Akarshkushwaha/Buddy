import { useState } from 'react'
import type { Settings } from '@shared/types'
import { TextInput } from '../ui'
import { saveSettings } from './save'

const WRONG = 'The day has to end after it starts.'

/** When the day starts and ends. Hours that make sense are saved when you leave a field; others never are. */
export function Hours({ settings }: { settings: Settings }) {
  const [start, setStart] = useState(settings.dayStart)
  const [end, setEnd] = useState(settings.dayEnd)
  const [checked, setChecked] = useState(false)
  const fits = start !== '' && start < end
  const field = (label: string, value: string, set: (value: string) => void) => (
    <TextInput
      type="time"
      required
      aria-label={label}
      aria-invalid={checked && !fits}
      value={value}
      // Inside a form this also keeps the form from being sent. The text below replaces the browser's bubble.
      ref={(input) => input?.setCustomValidity(fits ? '' : WRONG)}
      onInvalid={(event) => {
        event.preventDefault()
        setChecked(true)
      }}
      onChange={(event) => {
        set(event.target.value)
        setChecked(false)
      }}
      onBlur={() => {
        setChecked(true)
        if (fits && (start !== settings.dayStart || end !== settings.dayEnd)) {
          void saveSettings({ dayStart: start, dayEnd: end })
        }
      }}
      className="px-1.5! text-center [&::-webkit-calendar-picker-indicator]:hidden"
    />
  )
  return (
    <>
      <div className="flex items-center gap-1.5">
        {field('The day starts', start, setStart)}
        <span className="text-sm text-ink-3">to</span>
        {field('The day ends', end, setEnd)}
      </div>
      {checked && !fits && (
        <p role="alert" className="mt-1 text-sm text-late">
          {WRONG} Not saved.
        </p>
      )}
    </>
  )
}
