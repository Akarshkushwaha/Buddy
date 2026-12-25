import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { BuddyPose } from '@shared/types'
import { type Content, pageAt, pagesOf } from './content'
import { bubbleShape, type Tail } from './shape'
import './bubble.css'

/** Distance of his mouth from the lower edge of the window, or from the upper one when the bubble grows down. */
const MOUTH_AT = 60
/** The tail leaves the bubble this far from its lower edge, or from the upper one. */
const TAIL_FROM_EDGE = 26
/** How thick the paper is, seen from slightly above. */
const THICK = 5
/** A question with more letters than this is set small. If it is still too tall, it scrolls. */
const LONG_QUESTION = 150

/** Every word of the page holds its place from the start, so nothing moves while he speaks. */
function Words({ text, letters }: { text: string; letters: number }) {
  let before = 0
  return (
    <p className="voice wrap-anywhere">
      {text.split(/(?<=\s)/).map((word, index) => {
        const out = letters > before
        before += word.length
        return (
          <span key={index} className={out ? 'word out' : 'word'}>
            {word}
          </span>
        )
      })}
    </p>
  )
}

const Tick = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="mt-[3px] size-3.5 shrink-0 text-done">
    <path d="M2 9.2c1.6.9 2.7 2.2 3.5 4C7.4 8.700 10.200 5 14.200 2.300" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" />
  </svg>
)

/** Three thumbs of clay that take turns: he is at it. */
const Busy = () => (
  <span aria-hidden className="busy">
    <i />
    <i />
    <i />
  </span>
)

function TypeToHim({ onTell, onClose }: { onTell: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => field.current?.focus(), [])
  const send = (event?: FormEvent) => {
    event?.preventDefault()
    if (text.trim()) onTell(text.trim())
  }
  return (
    <form onSubmit={send}>
      <textarea
        ref={field}
        aria-label="Tell Buddy"
        placeholder="What shall I do?"
        value={text}
        rows={1}
        maxLength={2000}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            send()
          }
        }}
        className="voice field-sizing-content block max-h-40 min-h-7 w-60 resize-none bg-transparent outline-none"
      />
    </form>
  )
}

export interface BubbleProps {
  content: Content
  /** Letters of `content.says` that he has spoken. */
  spoken: number
  pose: Pick<BuddyPose, 'side' | 'grow'>
  leaving: boolean
  onAnswer: (yes: boolean) => void
  onTell: (text: string) => void
  onClose: () => void
}

/** His speech bubble. It fills its own small window; only the paper itself can be clicked. */
export function Bubble({ content, spoken, pose, leaving, onAnswer, onTell, onClose }: BubbleProps) {
  const { heard, says, step, done, mode } = content
  const paper = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = paper.current!
    const measure = () => setSize({ width: element.offsetWidth, height: element.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const tailSide = pose.side === 'left' ? 'right' : 'left'
  const tailY = pose.grow === 'up' ? size.height - TAIL_FROM_EDGE : TAIL_FROM_EDGE
  const tail: Tail = { side: tailSide, y: tailY }
  // Nobody can agree to what they cannot see, so a question is there at once and in one piece.
  const asking = mode === 'asking'
  const pages = says ? (asking ? [says] : pagesOf(says)) : []
  const { page, letters } = pageAt(pages, asking ? Infinity : spoken)
  const allSaid = !says || spoken >= says.length

  let body: ReactNode
  if (mode === 'typing') body = <TypeToHim onTell={onTell} onClose={onClose} />
  else if (says && asking) body = <p className={`wrap-anywhere whitespace-pre-wrap ${says.length > LONG_QUESTION ? 'max-h-52 overflow-y-auto text-sm' : 'voice'}`}>{says}</p>
  else if (says) body = <Words key={page} text={pages[page]!} letters={letters} />
  else if (mode === 'listening') body = heard ? <p className="voice wrap-anywhere">{heard}</p> : <p className="voice">I’m listening.</p>
  else if (mode === 'thinking') body = <p className="voice flex items-center gap-2.5">Hmm <Busy /></p>
  else if (mode === 'working') body = <p className="voice flex items-end gap-2.5">{step ?? 'On it'} <Busy /></p>

  return (
    <div
      className="bubble"
      data-side={pose.side}
      data-grow={pose.grow}
      data-leaving={leaving || undefined}
      style={{ [pose.grow === 'up' ? 'bottom' : 'top']: MOUTH_AT - TAIL_FROM_EDGE, '--tail': `${tailY}px` } as React.CSSProperties}
    >
      <svg aria-hidden width={size.width} height={size.height} className="absolute inset-0 overflow-visible">
        <path d={bubbleShape(size.width, size.height + THICK, tail)} className="slab" />
        <path d={bubbleShape(size.width, size.height, tail)} className="paper" />
      </svg>
      <div ref={paper} role="status" className="relative w-max max-w-[286px] min-w-24 px-[18px] pt-3 pb-3.5">
        {heard && mode !== 'listening' && <p className="mb-1 line-clamp-2 text-sm text-ink-3">“{heard}”</p>}
        {body}
        {allSaid && done.length > 0 && (
          <ul aria-label="What Buddy did" className="mt-2 space-y-1">
            {done.map((label, index) => (
              <li key={index} className="done flex gap-2 text-sm text-ink-2" style={{ animationDelay: `${index * 90}ms` }}>
                <Tick />
                <span className="line-clamp-2">{label}</span>
              </li>
            ))}
          </ul>
        )}
        {asking && (
          <div className="mt-3 flex gap-2.5 pb-1">
            <button type="button" className="clay yes voice" onClick={() => onAnswer(true)}>
              Yes, do it
            </button>
            <button type="button" className="clay no voice" onClick={() => onAnswer(false)}>
              No
            </button>
          </div>
        )}
        {content.stoppable && mode !== 'asking' && (
          <p className="mt-1.5 text-xs text-ink-3">
            {mode === 'listening' ? 'Esc if it was nothing' : 'Esc and I stop'}
          </p>
        )}
      </div>
    </div>
  )
}
