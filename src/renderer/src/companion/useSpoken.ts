import { useEffect, useRef, useState } from 'react'
import type { BuddyState } from '@shared/types'
import { useEvent } from '../lib/api'

/** Letters a second of the Windows voice, whose clips have no sound to measure, and of reading along in silence. */
const PACE = 15
/** Without any sound for this long, the words come by themselves. */
const SILENT_AFTER = 1200
const EVERY = 50

interface Clip {
  letters: number
  start: number
  seconds: number
}

/** The length of a WAV clip, from the bytes a second in its header. */
function secondsOf(wav: Uint8Array): number {
  const rate = new DataView(wav.buffer, wav.byteOffset, wav.byteLength).getUint32(28, true)
  return rate > 0 ? (wav.byteLength - 44) / rate : 0
}

/** How many letters of what he says have been spoken by now, so that the words appear as he says them. */
export function useSpoken({ activity, says, turn }: BuddyState): number {
  const [spoken, setSpoken] = useState(0)
  const clips = useRef<Clip[]>([])
  const speaking = says !== null && (activity === 'talking' || activity === 'asking' || activity === 'sorry')

  useEffect(() => {
    clips.current = []
    setSpoken(0)
  }, [turn, says])

  useEvent('voiceClip', ({ wav, text }) => {
    const last = clips.current.at(-1)
    const start = Math.max(performance.now(), last ? last.start + last.seconds * 1000 : 0)
    clips.current.push({ letters: text.length + 1, start, seconds: wav ? secondsOf(wav) : text.length / PACE })
  })
  useEvent('voiceHush', () => {
    clips.current = []
    setSpoken(Infinity)
  })

  useEffect(() => {
    if (!speaking) return
    const since = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const letters =
        clips.current.length > 0
          ? clips.current.reduce((sum, clip) => {
              const share = clip.seconds > 0 ? (now - clip.start) / 1000 / clip.seconds : 1
              return sum + clip.letters * Math.min(Math.max(share, 0), 1)
            }, 0)
          : ((now - since - SILENT_AFTER) / 1000) * PACE
      setSpoken((before) => Math.max(before, letters))
      if (letters >= says.length) clearInterval(timer)
    }, EVERY)
    return () => clearInterval(timer)
  }, [speaking, says, turn])

  // Once he is no longer talking, all of it can be read.
  return speaking ? spoken : Infinity
}
