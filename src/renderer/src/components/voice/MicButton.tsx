import { LoaderCircle, Mic, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { call, useQuery } from '../../lib/api'
import { useRecorder } from '../../lib/recorder'
import { cx, IconButton } from '../ui'
import { LiveSound } from './LiveSound'

/** The microphone must hear the user, not him. Work he is doing goes on. */
async function hush(): Promise<void> {
  const { activity } = await call('buddy.state')
  if (activity !== 'thinking' && activity !== 'working' && activity !== 'asking') await call('buddy.stop')
}

/** Speaking instead of typing: records, turns it into text and hands the text over. */
export function MicButton({ onText, onError, onListening }: {
  onText: (text: string) => void
  onError: (message: string) => void
  onListening?: (on: boolean) => void
}) {
  const { start, stop, cancel, analyser } = useRecorder()
  const [phase, setPhase] = useState<'idle' | 'recording' | 'writing'>('idle')
  const [unheard, setUnheard] = useState(false)
  const available = useQuery('ai.status', [], ['ai']).data?.speech

  const begin = async () => {
    if (available === false) return onError('Speaking needs a Sarvam or Groq key. Add one in Settings.')
    setUnheard(false)
    setPhase('recording')
    try {
      await hush()
      await start()
    } catch (error) {
      setPhase('idle')
      onError((error as Error).message)
    }
  }

  const finish = async () => {
    setPhase('writing')
    try {
      const recording = await stop()
      if (!recording) return
      const text = recording.silent ? '' : (await call('speech.transcribe', recording.audio, recording.mime)).trim()
      if (text) onText(text)
      else setUnheard(true)
    } catch (error) {
      onError((error as Error).message)
    } finally {
      setPhase('idle')
    }
  }

  useEffect(() => {
    if (!unheard) return
    const timer = setTimeout(() => setUnheard(false), 4000)
    return () => clearTimeout(timer)
  }, [unheard])

  const recording = phase === 'recording'
  useEffect(() => onListening?.(recording), [recording])

  // The microphone never stays on behind a window that is out of sight. What was said is kept.
  const latest = useRef(finish)
  latest.current = finish
  useEffect(() => {
    if (phase !== 'recording') return
    const onHide = () => void (document.hidden && latest.current())
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [phase])

  useEffect(() => {
    if (phase !== 'recording') return
    // Caught before the window sees it: Escape drops the recording first, and only then closes things.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      cancel()
      setPhase('idle')
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [phase, cancel])

  const label = { idle: 'Speak', recording: 'Stop and use what I said', writing: 'Writing what you said' }[phase]
  const Icon = { idle: Mic, recording: Square, writing: LoaderCircle }[phase]
  return (
    <span className="inline-flex items-center gap-1">
      <span role="status" className={cx('text-sm whitespace-nowrap text-ink-3', unheard && 'px-1.5')}>
        {unheard && 'Nothing heard'}
      </span>
      {phase === 'recording' && (
        <>
          <IconButton
            icon={X}
            label="Discard the recording (Esc)"
            onClick={() => {
              cancel()
              setPhase('idle')
            }}
          />
          <LiveSound analyser={analyser} className="h-9 w-32" />
        </>
      )}
      {/* One button for the whole cycle, so the keyboard focus stays on it. */}
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-busy={phase === 'writing'}
        onClick={() => void (phase === 'idle' ? begin() : phase === 'recording' && finish())}
        className="handcut inline-flex h-9 shrink-0 items-center justify-center gap-1.5 border-[1.5px] border-ink-3/55 bg-paper px-3 text-ink transition-colors hover:border-ink"
      >
        <Icon size={16} strokeWidth={2.4} aria-hidden className={cx(phase === 'writing' && 'animate-spin', phase === 'recording' && 'fill-current')} />
        {phase === 'idle' && <span className="voice text-sm">Say it</span>}
      </button>
    </span>
  )
}
