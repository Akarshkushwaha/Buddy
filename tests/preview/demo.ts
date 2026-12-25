import type { Events } from '@shared/api'
import type { BuddyPose, BuddyState } from '@shared/types'
import { beside, BODY, BUBBLE, bubbleAt, createLegs, type Neighbour, type Point } from '../../src/main/desktop/legs'

/**
 * Buddy without Electron: a painted desktop, a script in place of the AI, and his real movement code.
 *   buddy.html?demo                      the whole conversation, again and again
 *   buddy.html?demo&scene=ask            stays in one scene: listen, think, work, ask, talk, long, type, sit, hang, peek, cling, idle
 *   &wall=light | dark | busy | white    what is behind him
 */
const params = new URLSearchParams(location.search)
const TASKBAR = 48

type Listener = (payload: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const send = <E extends keyof Events>(event: E, payload: Events[E]) => {
  for (const listener of listeners.get(event) ?? []) listener(payload)
}

const ground = { left: 0, top: 0, right: innerWidth, bottom: innerHeight - TASKBAR }
const home = { x: innerWidth - 130, y: ground.bottom }
const app: Neighbour = { id: 1n, left: innerWidth * 0.3, top: innerHeight * 0.33, right: innerWidth * 0.76, bottom: innerHeight * 0.68 }
const legs = createLegs(home)

let state: BuddyState = { activity: 'idle', heard: null, says: null, step: null, actions: [], at: null, turn: 0 }
let typing = false
let root: HTMLElement
let bubble: HTMLIFrameElement

const place = () => bubbleAt(legs.mouth(), ground, state.at)
function pose(): BuddyPose {
  const { side, grow } = place()
  return { visible: true, ...legs.pose(), side, grow }
}

/** A clip nobody can hear, 18 beats a second, whose loudness still moves his mouth as speech would. */
function silentSpeech(text: string): Uint8Array {
  const rate = 8000
  const samples = Math.round((text.length / 15) * rate)
  const wav = new DataView(new ArrayBuffer(44 + samples * 2))
  const word = (at: number, letters: string) => [...letters].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF')
  wav.setUint32(4, 36 + samples * 2, true)
  word(8, 'WAVEfmt ')
  wav.setUint32(16, 16, true)
  wav.setUint16(20, 1, true)
  wav.setUint16(22, 1, true)
  wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true)
  wav.setUint16(32, 2, true)
  wav.setUint16(34, 16, true)
  word(36, 'data')
  wav.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const t = i / rate
    const loud = Math.max(0, Math.sin(t * 13) * 0.6 + Math.sin(t * 31) * 0.4)
    wav.setInt16(44 + i * 2, Math.sin(t * 2 * Math.PI * 18) * loud * 14000, true)
  }
  return new Uint8Array(wav.buffer)
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function set(patch: Partial<BuddyState>): void {
  state = { ...state, ...patch }
  if (state.at) {
    const target = beside(state.at, ground)
    if (!legs.near(target)) legs.workAt(target, state.at, ground)
  }
  send('buddy', state)
}

async function say(says: string, activity: 'talking' | 'asking' = 'talking', more: Partial<BuddyState> = {}): Promise<void> {
  set({ activity, says, step: null, ...more })
  send('voiceClip', { turn: state.turn, wav: silentSpeech(says), text: says, last: true })
  await wait((says.length / 15) * 1000 + 300)
}

const begin = () => set({ activity: 'listening', heard: null, says: null, step: null, actions: [], at: null, turn: state.turn + 1 })

const HEARD = 'Put the refund bug on my list for today and tell Priya I need until Thursday'
const TASK = { kind: 'task' as const, label: 'Added “Fix the refund bug” for today', id: 1 }
const field = () => ({ x: app.left + 330, y: app.bottom - 34 })

const scenes: Record<string, () => void | Promise<void>> = {
  idle: () => set({ activity: 'idle' }),
  listen: () => begin(),
  think: () => set({ activity: 'thinking', heard: HEARD, turn: state.turn + 1 }),
  work: () => set({ activity: 'working', heard: HEARD, step: 'Writing to Priya', actions: [TASK], at: field() }),
  ask: () => {
    set({ at: field() })
    return say('It’s written. Shall I send it to Priya?', 'asking')
  },
  talk: () => say('Sent. The refund bug is first today, then lunch.', 'talking', { actions: [TASK, { kind: 'computer', label: 'Sent the message to Priya', id: null }] }),
  long: () =>
    say(
      'You have three things left today. The refund bug comes first, it takes about an hour. After that the refund tests, and then you should really answer your supervisor, because the draft is due on Thursday. Campus Connect has been quiet for nine days.',
    ),
  type: () => {
    typing = true
    send('typing', true)
  },
  sit: () => legs.sitOn(app, app.right - 230, true, ground, 600),
  hang: () => legs.hangFrom(app, app.left + 160, ground, 600),
  peek: () => legs.peekOver(app, app.left + 260, ground, 600),
  cling: () => legs.climbEdge(ground, 600),
}

async function wholeStory(): Promise<void> {
  for (;;) {
    await wait(1800)
    begin()
    await wait(1700)
    set({ heard: HEARD })
    await wait(700)
    set({ activity: 'thinking' })
    await wait(1700)
    set({ activity: 'working', step: 'Adding the task' })
    await wait(1100)
    set({ step: 'Looking for Priya', actions: [TASK], at: { x: app.left + 60, y: app.top + 90 } })
    await wait(3000)
    set({ step: 'Writing the message', at: field() })
    await wait(3000)
    await say('It’s written. Shall I send it to Priya?', 'asking')
    await wait(1500)
    set({ activity: 'working', says: null, step: 'Sending it' })
    await wait(1100)
    await say('Sent. The refund bug comes first today.', 'talking', {
      at: null,
      actions: [TASK, { kind: 'computer', label: 'Sent the message to Priya', id: null }],
    })
    set({ activity: 'idle' })
    legs.letGo(ground.bottom)
    await wait(2500)
    legs.go(home.x, ground.bottom, 'run')
    await wait(3500)
    legs.sitOn(app, app.right - 230, true, ground, 6)
    await wait(17_000)
    legs.go(home.x, ground.bottom, 'walk')
    await wait(4000)
  }
}

const walls: Record<string, string> = {
  light: 'linear-gradient(170deg, #dfe9ec, #f4eee2 60%, #e8d9c4)',
  white: '#ffffff',
  dark: 'linear-gradient(200deg, #1a1c24, #101218)',
  busy: `repeating-conic-gradient(#d9572b 0 8%, #f3e9d2 0 14%, #1f6f78 0 23%, #eab13c 0 31%, #20233a 0 40%) 0 0 / 190px 150px`,
}

function paintDesktop(): void {
  const wall = params.get('wall') ?? 'light'
  const night = wall === 'dark'
  document.body.style.cssText = `margin:0;overflow:hidden;height:100vh;background:${walls[wall] ?? walls.light}`
  const box = (css: string, html = '') => {
    const element = document.createElement('div')
    element.style.cssText = `position:absolute;box-sizing:border-box;${css}`
    element.innerHTML = html
    document.body.prepend(element)
    return element
  }
  box(`left:0;right:0;bottom:0;height:${TASKBAR}px;background:${night ? '#1f2129' : '#eef1f4'};z-index:3`)
  const line = (width: number, color = night ? '#4b5162' : '#c3cad3') =>
    `<div style="height:7px;width:${width}%;margin:11px 0;border-radius:4px;background:${color}"></div>`
  box(
    `left:${app.left}px;top:${app.top}px;width:${app.right - app.left}px;height:${app.bottom - app.top}px;z-index:1;` +
      `border-radius:9px;overflow:hidden;background:${night ? '#272a34' : '#ffffff'};box-shadow:0 12px 34px #0005`,
    `<div style="height:32px;background:${night ? '#1e2028' : '#e9edf1'}"></div>
     <div style="padding:8px 24px">${[62, 48, 71, 30, 55, 40].map((width) => line(width)).join('')}</div>`,
  )
}

function mount(): void {
  root = document.getElementById('root')!
  root.style.cssText = `position:absolute;left:0;top:0;width:${BODY.width}px;height:${BODY.height}px;z-index:2`
  bubble = document.createElement('iframe')
  bubble.style.cssText = `position:absolute;left:0;top:0;width:${BUBBLE.width}px;height:${BUBBLE.height}px;border:0;z-index:4;color-scheme:normal`
  document.body.append(bubble)
  window.open = () => bubble.contentWindow
}

function draw(): void {
  const move = (element: HTMLElement, { x, y }: Point) => (element.style.transform = `translate(${x}px, ${y}px)`)
  move(root, legs.corner())
  move(bubble, place())
  root.style.zIndex = legs.behind() ? '0' : '2'
}

let lastPose = ''
let last = performance.now()
function frame(now: number): void {
  const landed = legs.step(Math.min((now - last) / 1000, 0.05), state.activity !== 'idle')
  last = now
  draw()
  const next = JSON.stringify(pose())
  if (next !== lastPose) send('pose', JSON.parse((lastPose = next)) as BuddyPose)
  if (landed) send('landed', null)
  requestAnimationFrame(frame)
}

/** What the main process would answer. */
const calls: Record<string, (...args: never[]) => unknown> = {
  'buddy.state': () => state,
  'buddy.pose': pose,
  'buddy.listen': begin,
  'buddy.stop': () => set({ activity: 'idle', at: null }),
  'buddy.answer': () => set({ activity: 'idle', at: null }),
  'buddy.type': (on: boolean) => {
    typing = on
    send('typing', typing)
  },
  'buddy.tell': (text: string) => {
    set({ activity: 'thinking', heard: text, says: null, turn: state.turn + 1 })
    void wait(1500).then(() => say('I heard you, but this is only a picture of a desktop.')).then(() => set({ activity: 'idle' }))
  },
  'buddy.drop': () => {
    const { x, y } = legs.soles()
    const onto = x > app.left && x < app.right && Math.abs(app.top - y) < 130
    legs.drop(ground.bottom, onto ? { window: app, sit: true, seconds: 600 } : null)
  },
}

export function startDemo(): void {
  window.buddy = {
    call: async (name, args) => ({ ok: true, value: calls[name]?.(...(args as never[])) }),
    on: (event, listener) => {
      const all = listeners.get(event) ?? new Set()
      listeners.set(event, all.add(listener as Listener))
      return () => all.delete(listener as Listener)
    },
  }
  addEventListener('DOMContentLoaded', () => {
    paintDesktop()
    mount()
  })
  let pointer: Point = { x: 0, y: 0 }
  addEventListener('pointermove', ({ clientX, clientY }) => {
    pointer = { x: clientX, y: clientY }
    if (legs.held()) legs.carryTo(pointer)
    const from = (corner: Point) => ({ x: clientX - corner.x, y: clientY - corner.y })
    send('pointer', { body: from(legs.corner()), bubble: from(place()) })
  })
  calls['buddy.carry'] = () => legs.carryTo(pointer)
  addEventListener('load', () => {
    requestAnimationFrame(frame)
    const scene = scenes[params.get('scene') ?? '']
    void wait(400).then(() => (scene ? scene() : wholeStory()))
  })
}
