import { type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Api, Events } from '@shared/api'
import type { BuddyPose, BuddyState } from '@shared/types'
import { BuddyStage, HEAD, type Stage } from '../buddy/index'
import { call, useEvent } from '../lib/api'
import { useHour, useLight } from '../lib/light'
import { useVoice } from '../voice'
import { Bubble } from './Bubble'
import { BubbleWindow } from './BubbleWindow'
import { type Content, contentOf, lingers } from './content'
import { useSpoken } from './useSpoken'

/** A second click within this time opens the town instead. */
const DOUBLE_CLICK = 230
/** Moving further than this with the button down picks him up. */
const PICK_UP = 6
/** So much stroking over his head, in CSS pixels, before he shows that he likes it. */
const STROKES = 170
const LEAVING = 150

const nobody: BuddyState = { activity: 'idle', heard: null, says: null, step: null, actions: [], at: null, turn: 0 }

/** The window can hardly show a message about a call that failed, so it goes to the log. */
function tell<K extends keyof Api>(name: K, ...args: Parameters<Api[K]>): void {
  call(name, ...args).catch((error: unknown) => console.warn(`${name} failed:`, error))
}

/** Keeps the last words for a moment after he has finished, then lets them go. */
function useBubble(state: BuddyState, typing: boolean, held: boolean): { content: Content | null; leaving: boolean } {
  const current = contentOf(state, typing)
  const [kept, setKept] = useState<Content | null>(null)
  const [leaving, setLeaving] = useState(false)
  const last = useRef<Content | null>(null)
  if (current) last.current = current
  const over = current === null

  useEffect(() => {
    if (!over) {
      setLeaving(false)
      return
    }
    const content = last.current
    last.current = null
    // A question, a field or "I'm listening" is of no use once it is over.
    if (!content || held) return
    const wait = content.mode === 'talking' ? lingers(content) : 0
    setKept(content)
    const leave = setTimeout(() => setLeaving(true), wait)
    const gone = setTimeout(() => setKept(null), wait + LEAVING)
    return () => {
      clearTimeout(leave)
      clearTimeout(gone)
      last.current = content
    }
  }, [over, held])

  return { content: current ?? kept, leaving: over && leaving }
}

/** Buddy on the desktop. This page fills his small window and draws his speech bubble into a second one. */
export function Companion() {
  useLight()
  const hour = useHour()
  const { mouth } = useVoice()
  const stage = useRef<Stage>(null)
  const paper = useRef<HTMLDivElement>(null)
  const [state, setState] = useState(nobody)
  const [pose, setPose] = useState<BuddyPose | null>(null)
  const [typing, setTyping] = useState(false)
  const [look, setLook] = useState<{ x: number; y: number } | null>(null)
  const [overBubble, setOverBubble] = useState(false)
  const spoken = useSpoken(state)
  const { content, leaving } = useBubble(state, typing, overBubble)

  useLayoutEffect(() => {
    // A dark colour scheme would paint the page behind him black.
    document.documentElement.style.colorScheme = 'normal'
  }, [hour])

  useEvent('buddy', setState)
  useEvent('pose', setPose)
  useEvent('typing', setTyping)
  useEvent('landed', () => stage.current?.react('land'))
  useEffect(() => {
    void call('buddy.state').then(setState)
    void call('buddy.pose').then(setPose)
  }, [])

  const showing = content !== null
  useEffect(() => tell('buddy.bubble', showing), [showing])

  // ── The mouse ───────────────────────────────────────────────────────────

  const press = useRef<{ x: number; y: number; carried: boolean } | null>(null)
  const touchable = useRef(false)
  const click = useRef<ReturnType<typeof setTimeout>>(undefined)
  const strokes = useRef({ x: 0, way: 0, since: 0 })

  const stroke = useCallback(({ x, y }: { x: number; y: number }) => {
    const now = performance.now()
    const stroking = strokes.current
    if (y < HEAD.top || y > HEAD.bottom || now - stroking.since > 1400) strokes.current = { x, way: 0, since: now }
    else {
      stroking.way += Math.abs(x - stroking.x)
      stroking.x = x
      if (stroking.way < STROKES) return
      strokes.current = { x, way: 0, since: now }
      stage.current?.react('pet')
    }
  }, [])

  const onPointer = (pointer: Events['pointer']) => {
    const box = paper.current?.querySelector('.bubble')?.getBoundingClientRect()
    const onPaper =
      !!pointer && !!box && pointer.bubble.x > box.left && pointer.bubble.x < box.right && pointer.bubble.y > box.top && pointer.bubble.y < box.bottom
    const onHim = !!pointer && (stage.current?.hit(pointer.body.x, pointer.body.y) ?? false)
    setOverBubble(onPaper)
    setLook(
      pointer && {
        x: Math.max(-1, Math.min(1, (pointer.body.x - innerWidth / 2) / 260)),
        y: Math.max(-1, Math.min(1, (pointer.body.y - innerHeight / 3) / 260)),
      },
    )
    if (onHim && pointer && !press.current) stroke(pointer.body)
    const on = onPaper || onHim || press.current !== null
    if (on === touchable.current) return
    touchable.current = on
    tell('buddy.touchable', on)
  }
  useEvent('pointer', onPointer)

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !stage.current?.hit(event.clientX, event.clientY)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { x: event.screenX, y: event.screenY, carried: false }
  }
  const onMove = ({ screenX, screenY }: PointerEvent) => {
    const from = press.current
    if (!from) return
    const dx = screenX - from.x
    const dy = screenY - from.y
    if (!from.carried && Math.hypot(dx, dy) < PICK_UP) return
    press.current = { x: screenX, y: screenY, carried: true }
    tell('buddy.carry', dx, dy)
  }
  const onUp = () => {
    const from = press.current
    press.current = null
    if (!from) return
    if (from.carried) return tell('buddy.drop')
    if (click.current) {
      clearTimeout(click.current)
      click.current = undefined
      return tell('town.open')
    }
    // He shows at once that he noticed, whatever the click turns out to be.
    stage.current?.react('wake')
    click.current = setTimeout(() => {
      click.current = undefined
      const { activity } = state
      const resting = activity === 'idle' || activity === 'sleeping' || activity === 'listening'
      tell(resting ? 'buddy.listen' : 'buddy.stop')
    }, DOUBLE_CLICK)
  }

  return (
    <div
      className="h-full touch-none overflow-hidden select-none"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onLostPointerCapture={onUp}
      onContextMenu={() => tell('buddy.menu')}
    >
      {pose && (
        <BuddyStage
          ref={stage}
          state={state}
          mouth={mouth}
          look={look}
          gait={pose.gait}
          still={pose.still}
          facing={pose.facing}
          hour={hour}
          carried={pose.carried}
          paused={!pose.visible}
        />
      )}
      <BubbleWindow>
        <div ref={paper}>
          {content && pose && (
            <Bubble
              content={content}
              spoken={spoken}
              pose={pose}
              leaving={leaving}
              onAnswer={(yes) => tell('buddy.answer', yes)}
              onTell={(text) => {
                tell('buddy.type', false)
                tell('buddy.tell', text)
              }}
              onClose={() => tell('buddy.type', false)}
            />
          )}
        </div>
      </BubbleWindow>
    </div>
  )
}
