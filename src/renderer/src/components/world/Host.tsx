import { Component, type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import type { BuddyActivity, BuddyState } from '@shared/types'
import { BuddyStage, CONTACT, MOUTH, SPEED, STAGE } from '../../buddy/index'
import { useHour } from '../../lib/light'
import { useVoice } from '../../voice'
import { lit } from './lit'

/** Without a picture of him the questions still have to come. */
const PATIENCE = 3500
const LETTERS_A_SECOND = 17
/** A pause between two words is not the end of the sentence. */
const PAUSE = 600

const soles = CONTACT.stand
/** Where he stands, for the page as well: the bubble has to begin at his mouth. */
export const place = {
  '--tall': 'min(82vh, 45vw)',
  '--floor': '58px',
  '--host-x': 'max(12rem, 16.5vw)',
  '--mouth-y': `calc(var(--floor) + var(--tall) * ${(soles.y - MOUTH.stand.y) / STAGE.height})`,
} as CSSProperties

/** Buddy, large, on the jetty in front. He walks in, says his line and then does what `mood` says. */
export function Host({ words, mood, onArrived }: { words: string; mood: BuddyActivity; onArrived: () => void }) {
  const hour = useHour()
  const voice = useVoice()
  const walker = useRef<HTMLDivElement>(null)
  const [arrived, setArrived] = useState(false)
  const [talking, setTalking] = useState(false)
  const [sounding, setSounding] = useState(false)
  const heardAt = useRef(-Infinity)
  const settle = useRef(() => {})
  settle.current = () => {
    if (arrived) return
    setArrived(true)
    onArrived()
  }

  useEffect(() => {
    const timer = setTimeout(() => settle.current(), PATIENCE)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!arrived) return
    setTalking(true)
    const timer = setTimeout(() => setTalking(false), (words.length / LETTERS_A_SECOND) * 1000)
    return () => clearTimeout(timer)
  }, [arrived, words])

  // His voice may come seconds after the words, and he goes on talking until it ends.
  useEffect(() => {
    const timer = setInterval(() => setSounding(performance.now() - heardAt.current < PAUSE), 150)
    return () => clearInterval(timer)
  }, [])

  const walkIn = () => {
    const element = walker.current!
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return settle.current()
    const way = element.getBoundingClientRect().right
    const pace = (SPEED.walk * element.clientHeight) / STAGE.height
    // Slow enough for his feet not to slide, but nobody wants to wait for him.
    const walk = element.animate({ translate: [`calc(-50% - ${way}px) 0`, '-50% 0'] }, { duration: Math.min(PATIENCE - 600, (way / pace) * 1000) })
    walk.onfinish = () => settle.current()
  }
  // His lips follow the sound. Without any they move while the words appear.
  const mouth = () => {
    const now = performance.now()
    const open = voice.mouth()
    if (open > 0.02) heardAt.current = now
    if (now - heardAt.current < PAUSE || !talking) return open
    return Math.abs(Math.sin(now / 95) * Math.sin(now / 310)) * 0.7
  }
  const state: BuddyState = {
    activity: mood === 'idle' && (talking || sounding) ? 'talking' : mood,
    heard: null, says: words, step: null, actions: [], at: null, turn: 0,
  }

  return (
    <>
      <Jetty />
      <Unseen>
        <div
          ref={walker}
          aria-hidden
          className="pointer-events-none absolute left-(--host-x) h-(--tall) -translate-x-1/2"
          style={{
            aspectRatio: `${STAGE.width} / ${STAGE.height}`,
            bottom: `calc(var(--floor) - var(--tall) * ${(STAGE.height - soles.y) / STAGE.height})`,
          }}
        >
          <BuddyStage state={state} mouth={mouth} hour={hour} gait={arrived ? 'stand' : 'walk'} facing={arrived ? 0 : 1} onReady={walkIn} />
        </div>
      </Unseen>
    </>
  )
}

/** The first meeting goes on without his picture on a computer that cannot draw it. */
class Unseen extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render = () => (this.state.failed ? null : this.props.children)
}

const PLANKS = 11

/** The end of a jetty in the foreground, cut off by the edge of the window. */
function Jetty() {
  // The planks run towards the viewer, so they spread a little from the back edge to the front.
  const back = (i: number) => -30 + i * 41
  const front = (i: number) => -52 + i * 46
  return (
    <svg viewBox="0 0 470 110" preserveAspectRatio="xMinYMax meet" aria-hidden className="absolute bottom-0 left-0 w-[max(24rem,34vw)]">
      {[70, 252, 412].map((x) => (
        <path key={x} d={`M${x} 60h30l2 70h-34Z`} fill={lit('#6f4526')} />
      ))}
      <path d={`M${front(0)} 62H${front(PLANKS)}l-3 26H${front(0)}Z`} fill={lit('#8d5a30')} />
      {Array.from({ length: PLANKS }, (_, i) => (
        <g key={i}>
          <path
            d={`M${back(i) + 1} ${14 + (i % 3)}L${back(i + 1) - 1} ${14 + (i % 2)}L${front(i + 1) - 1.5} ${62 + (i % 2) * 2}L${front(i) + 1.5} ${62 + (i % 2) * 2}Z`}
            fill={lit(['#d9a566', '#cf9857', '#dfad70'][i % 3]!)}
          />
          <path
            d={`M${front(i) + 1.5} ${62 + (i % 2) * 2}H${front(i + 1) - 1.5}v9H${front(i) + 1.5}Z`}
            fill={lit(['#a86e3a', '#9f6633', '#b07640'][i % 3]!)}
          />
        </g>
      ))}
    </svg>
  )
}
