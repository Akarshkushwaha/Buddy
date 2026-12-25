import { useEffect, useMemo } from 'react'
import { useEvent } from '../lib/api'
import { createMicrophone } from './microphone'
import { createSpeaker } from './speaker'

/**
 * Buddy's ears and mouth in a window. It opens nothing until the main process sends it one of its events, and it lets go of
 * the microphone when told to, because only one window at a time has them.
 */
export function useVoice(): { mouth: () => number } {
  const speaker = useMemo(createSpeaker, [])
  const microphone = useMemo(createMicrophone, [])
  useEvent('voiceMic', (on) => (on ? microphone.open() : microphone.close()))
  useEvent('voiceClip', speaker.play)
  useEvent('voiceHush', speaker.hush)
  useEffect(
    () => () => {
      microphone.close()
      speaker.hush()
    },
    [microphone, speaker],
  )
  return speaker
}
