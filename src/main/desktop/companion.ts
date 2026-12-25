import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, type BrowserWindowConstructorOptions, Menu, powerMonitor, screen } from 'electron'
import type { Events } from '@shared/api'
import type { BuddyPose, BuddyState } from '@shared/types'
import icon from '../../../resources/icon.ico?asset'
import { showing, testing } from './env'
import { beside, BODY, BUBBLE, bubbleAt, chances, createLegs, onGround, type Point } from './legs'
import { displayAt, groundAt, isCovered, neighbour, roomForLegs, scalingAt, seat } from './surroundings'
import { bringToFront, foreground, frameOf, isFullScreenInFront, moveWindow, stack } from './win32'
import { keepInside, loadPage, send, townInFront, webPreferences } from './windows'

const FRAME = 16
/** While he sits or hangs, only the window under him is watched. */
const RESTING = 80
const SECOND = 1000
/** The pointer is only looked up, never hooked: a hook would make the mouse stutter whenever this process is busy. */
const POINTER_FAR = 120
const POINTER_NEAR = 30
/** From this distance he notices the pointer. */
const NOTICES = 420
/** After this long without a key or the mouse he goes to sleep. */
const ASLEEP_AFTER = 5 * 60
const NAP = 60 * 60_000
/** He plays only while the hands are off the keyboard, but somebody is still there to see it. */
const PLAY_WHEN_IDLE = [4, 90] as const
const PLAY_EVERY = [4 * 60_000, 10 * 60_000] as const
/** So long he stays somewhere on the taskbar before he walks home. */
const STAY = 9000
/** Good news waits for a pause in the typing, but not forever. */
const PAUSE = 3
const LONGEST_WAIT = 3 * 60_000
const IDLE_IN_TESTS = 10

export interface CompanionTools {
  /** What he should do when the user picks it in his menu. */
  listen: () => void
  dictate: () => void
  openTown: (to?: Events['navigate']) => void
  /** He is asleep because the user asked for it, so he must not hear his name. */
  napping: (on: boolean) => void
  /** False until the first meeting in the main window is over. */
  met: () => boolean
}

const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low)
const inside = ({ x, y }: Point, { width, height }: { width: number; height: number }) =>
  x >= 0 && y >= 0 && x < width && y < height

/** Buddy on the desktop: his window, his speech bubble's window, and where he stands, runs and sleeps. */
export function createCompanion(tools: CompanionTools) {
  const placeFile = join(app.getPath('userData'), 'place.json')
  let state: BuddyState = { activity: 'idle', heard: null, says: null, step: null, actions: [], at: null, turn: 0 }
  let body: BrowserWindow
  let bubble: BrowserWindow | null = null
  let bubbleWanted = false
  let typing = false
  /** What had the keyboard before his text field or menu took it. */
  let before: bigint | null = null
  let touchable = false
  let hidden = true
  let entering = false
  /** He is up at a spot in an app, or was a moment ago. */
  let working = false
  let napUntil = 0
  /** The user sent him off the screen. He comes back when he is called. */
  let sentAway = false
  let userAway = false
  let runner: NodeJS.Timeout | undefined
  let looker: NodeJS.Timeout | undefined
  /** His window is closed, which only happens when Buddy quits. Nothing may move, look or draw any more. */
  let gone = false
  let lastPose = ''
  let behind: bigint | null = null
  let nextPlay = Date.now() + between(PLAY_EVERY)
  let homeAt = 0
  let waiting: { work: () => void; since: number }[] = []

  let home = readHome()
  const legs = createLegs(home)

  const ground = () => groundAt({ x: legs.soles().x, y: legs.soles().y - BODY.height / 2 })

  /** Where the user last put him. The first time that is the lower right, next to the clock. */
  function readHome(): Point {
    const { workArea } = screen.getPrimaryDisplay()
    const corner = { x: workArea.x + workArea.width - 130, y: workArea.y + workArea.height }
    try {
      const { x, y } = JSON.parse(readFileSync(placeFile, 'utf8')) as Point
      if (Number.isFinite(x) && Number.isFinite(y)) return onGround(x, groundAt({ x, y: y - 1 }))
    } catch {
      // Never moved yet.
    }
    return onGround(corner.x, groundAt(corner))
  }

  const isBusy = () => typing || (state.activity !== 'idle' && state.activity !== 'sleeping')
  const spot = () => (isBusy() ? state.at : null)
  /** While he climbs over to the next spot, a click made there for the user must not land on him. */
  const letsClicksThrough = () => state.activity === 'working' && legs.moving()

  const shownState = (): BuddyState =>
    state.activity === 'idle' && !typing && (userAway || napUntil > 0) ? { ...state, activity: 'sleeping' } : state

  const bubblePlace = () => bubbleAt(legs.mouth(), ground(), spot())

  function pose(): BuddyPose {
    const { side, grow } = bubblePlace()
    return { visible: !hidden, ...legs.pose(), side, grow }
  }

  function tellPose(): void {
    const next = pose()
    const key = JSON.stringify(next)
    if (key === lastPose) return
    lastPose = key
    send(body, 'pose', next)
  }

  function leave(): void {
    gone = true
    hidden = true
    clearTimeout(runner)
    clearTimeout(pointerTimer)
    clearInterval(looker)
    screen.off('display-metrics-changed', settle)
    screen.off('display-added', settle)
    screen.off('display-removed', settle)
  }

  /** Whoever still calls him while Buddy quits is not heard. */
  const whileThere =
    <A extends unknown[]>(work: (...args: A) => void) =>
    (...args: A): void => {
      if (!gone) work(...args)
    }

  const handleOf = (window: BrowserWindow) => window.getNativeWindowHandle().readBigUInt64LE()

  /** On real pixels: at 150 % scaling, whole CSS pixels would make him judder. */
  function put(window: BrowserWindow, place: Point): void {
    if (window.isDestroyed()) return
    // A window that is only drawn in memory does not exist for Windows.
    if (!showing) return window.setPosition(Math.round(place.x), Math.round(place.y))
    const { x, y } = scalingAt(legs.soles()).real(place)
    moveWindow(handleOf(window), x, y)
  }

  function putWindows(): void {
    put(body, legs.corner())
    if (bubble && bubbleWanted) put(bubble, bubblePlace())
    const over = legs.behind() ? (legs.on()?.id ?? null) : null
    if (over !== behind) {
      behind = over
      if (showing) stack(handleOf(body), over)
    }
    tellPose()
  }

  /** Runs at full speed while he moves, slowly while he sits somewhere, and not at all when he stands around. */
  function run(): void {
    if (runner || gone) return
    let last = performance.now()
    let followed = 0
    const tick = () => {
      // Cleared first: if this frame fails, `look` can still start him again.
      runner = undefined
      const now = performance.now()
      const window = legs.on()
      if (window) {
        const before = legs.corner()
        const frame = frameOf(window.id)
        legs.windowMoved(frame && scalingAt(legs.soles()).css(frame), ground())
        const after = legs.corner()
        if (before.x !== after.x || before.y !== after.y) followed = now
      }
      const landed = legs.step(Math.min((now - last) / SECOND, 0.1), isBusy())
      last = now
      putWindows()
      if (landed) send(body, 'landed', null)
      if (entering && !legs.moving()) {
        entering = false
        look()
      }
      if (legs.moving() || legs.out()) {
        clearTimeout(runner)
        // A window that has just moved will move again.
        runner = setTimeout(tick, legs.moving() || now - followed < SECOND ? FRAME : RESTING)
      } else {
        homeAt = Date.now() + STAY
      }
    }
    runner = setTimeout(tick, FRAME)
  }

  function goHome(): void {
    legs.go(home.x, ground().bottom, legs.soles().y < ground().bottom - 1 ? 'run' : 'walk')
    run()
  }

  /** Follows what he is doing: over to the spot he works at, and down again when all is done. */
  function follow(): void {
    if (hidden || legs.held()) return
    const at = spot()
    if (at) {
      const area = groundAt(at)
      const target = beside(at, area)
      if (displayAt(at).id !== displayAt(legs.soles()).id) legs.place(onGround(target.x, area))
      if (legs.near(target)) return tellPose()
      legs.workAt(target, at, area)
    } else if (!isBusy()) {
      homeAt = Date.now() + 1500
      // The spot he worked at is of no interest any more.
      if (working) legs.letGo(ground().bottom)
    } else if (legs.behind()) legs.letGo(ground().bottom)
    else legs.halt()
    working = at !== null || (working && isBusy())
    putWindows()
    run()
  }

  function show(next: BuddyState): void {
    if (napUntil > 0 && next.activity !== 'idle') wakeUp()
    if (next.activity === 'listening') sentAway = false
    state = next
    // Shown first, so that he can be seen running to the spot.
    look()
    follow()
    send(body, 'buddy', shownState())
  }

  // ── What is going on around him ─────────────────────────────────────────

  /** Once a second: may he be seen, is he asleep, is it time to go home, for a stroll or for good news? */
  function look(): void {
    const now = Date.now()
    // In a test it must not matter what the person at this computer is doing.
    const idle = testing ? IDLE_IN_TESTS : powerMonitor.getSystemIdleTime()
    const wasAsleep = shownState().activity === 'sleeping'
    if (napUntil > 0 && now > napUntil) wakeUp()
    userAway = idle >= ASLEEP_AFTER
    const locked = !testing && powerMonitor.getSystemIdleState(ASLEEP_AFTER) === 'locked'
    const outOfPlace = showing && (isFullScreenInFront() || (townInFront() && !entering))
    const away = !tools.met() || locked || ((outOfPlace || sentAway) && !isBusy())
    if (away !== hidden) appear(!away)
    if ((shownState().activity === 'sleeping') !== wasAsleep) send(body, 'buddy', shownState())
    if (hidden || legs.held()) return
    if (legs.moving() || legs.out()) run()
    if (legs.on()) keepGrip()
    if (isBusy() || legs.moving()) return

    const [first] = waiting
    if (first && (idle >= PAUSE || now - first.since > LONGEST_WAIT)) {
      waiting.shift()
      if (!legs.out()) walkUp()
      first.work()
    } else if (legs.out()) return
    else if (now > homeAt && !legs.near(home)) goHome()
    else if (now > nextPlay && idle >= PLAY_WHEN_IDLE[0] && idle < PLAY_WHEN_IDLE[1] && !wasAsleep && !bubbleWanted) play()
  }

  /** He lets go when another window has come between him and the user. */
  function keepGrip(): void {
    const window = legs.on()
    const grip = legs.grip()
    if (!window || !grip || !isCovered(window.id, grip)) return
    legs.letGo(ground().bottom)
    run()
  }

  /** Now and then he does something for himself. */
  function play(): void {
    nextPlay = Date.now() + between(PLAY_EVERY)
    const area = ground()
    const window = neighbour(ground())
    const possible = window ? chances(window, area) : []
    const choice = possible[Math.floor(Math.random() * possible.length)]
    if (!window || !choice || (choice === 'cling' && Math.random() < 0.5)) {
      const way = (80 + Math.random() * 220) * (Math.random() < 0.5 ? -1 : 1)
      legs.go(onGround(home.x + way, groundAt(home)).x, area.bottom, 'walk')
    } else if (choice === 'cling') legs.climbEdge(area, between([5, 9]))
    else if (choice === 'sit') {
      const { x, legsMayDangle } = seat(window)
      legs.sitOn(window, x, legsMayDangle, area, between([60, 180]))
    } else {
      const x = onGround(window.left + 80 + Math.random() * (window.right - window.left - 160), area).x
      if (choice === 'hang') legs.hangFrom(window, x, area, between([6, 11]))
      else legs.peekOver(window, x, area, between([5, 9]))
    }
    run()
  }

  /** A few steps towards the middle of the screen: he has something to say. */
  function walkUp(): void {
    const area = groundAt(home)
    const way = (area.left + area.right) / 2 - home.x
    legs.go(home.x + Math.sign(way) * Math.min(150, Math.abs(way)), area.bottom, 'run')
    run()
  }

  function appear(on: boolean): void {
    hidden = !on
    if (on) {
      const { bottom } = groundAt(home)
      // He jumps back onto the taskbar from wherever he was.
      legs.place({ x: home.x, y: bottom - 150 })
      legs.letGo(bottom)
      putWindows()
      if (showing) {
        body.showInactive()
        body.moveTop()
      }
      run()
      watchPointer()
    } else {
      body.hide()
      touch(false)
    }
    showBubble()
    tellPose()
  }

  function showBubble(): void {
    if (!bubble || bubble.isDestroyed()) return
    if (hidden || !bubbleWanted) bubble.hide()
    else {
      putWindows()
      if (showing && !bubble.isVisible()) bubble.showInactive()
    }
  }

  // ── Mouse and keyboard ──────────────────────────────────────────────────

  function touch(on: boolean): void {
    if (on === touchable) return
    touchable = on
    body.setIgnoreMouseEvents(!on)
    bubble?.setIgnoreMouseEvents(!on)
  }

  let pointerTimer: NodeJS.Timeout | undefined
  let pointerKey = ''
  function watchPointer(): void {
    clearTimeout(pointerTimer)
    if (hidden) return
    pointerTimer = setTimeout(watchPointer, POINTER_FAR)
    const pointer = screen.getCursorScreenPoint()
    const from = (corner: Point) => ({ x: Math.round(pointer.x - corner.x), y: Math.round(pointer.y - corner.y) })
    const onBody = from(legs.corner())
    const onBubble = from(bubblePlace())
    const near = inside(onBody, BODY) || (bubbleWanted && inside(onBubble, BUBBLE))
    const noticed = Math.hypot(onBody.x - BODY.width / 2, onBody.y - BODY.height / 2) < NOTICES
    const key = noticed || near ? `${onBody.x} ${onBody.y} ${onBubble.x} ${onBubble.y}` : ''
    if (key !== pointerKey) {
      pointerKey = key
      send(body, 'pointer', key ? { body: onBody, bubble: onBubble } : null)
    }
    if (!near) return
    clearTimeout(pointerTimer)
    pointerTimer = setTimeout(watchPointer, POINTER_NEAR)
  }

  /** Takes the keyboard for a window that normally never has it. */
  function takeFocus(window: BrowserWindow): void {
    if (!showing) return
    before ??= foreground()?.handle ?? null
    window.setFocusable(true)
    window.setSkipTaskbar(true)
    window.focus()
  }

  function giveFocusBack(window: BrowserWindow): void {
    if (!showing || window.isDestroyed()) return
    // Only if the user has not gone somewhere else already.
    if (window.isFocused() && before) bringToFront(before)
    before = null
    window.setFocusable(false)
  }

  function type(on: boolean): void {
    if (on === typing || !bubble || (on && !tools.met())) return
    typing = on
    if (on) {
      wakeUp()
      sentAway = false
      look()
      bubbleWanted = true
      showBubble()
      follow()
      takeFocus(bubble)
    } else giveFocusBack(bubble)
    send(body, 'typing', on)
    send(body, 'buddy', shownState())
  }

  function nap(): void {
    napUntil = Date.now() + NAP
    tools.napping(true)
    send(body, 'buddy', shownState())
  }

  function hide(on = true): void {
    sentAway = on
    look()
  }

  function wakeUp(): void {
    if (napUntil === 0) return
    napUntil = 0
    tools.napping(false)
    send(body, 'buddy', shownState())
  }

  function menu(): void {
    if (!showing) return
    const asleep = napUntil > 0
    takeFocus(body)
    Menu.buildFromTemplate([
      { label: 'Talk', click: tools.listen },
      { label: 'Type to him', click: () => type(true) },
      { label: 'Dictate', click: tools.dictate },
      { label: 'Open the town', click: () => tools.openTown() },
      { type: 'separator' },
      asleep ? { label: 'Wake up', click: wakeUp } : { label: 'Sleep for an hour', click: nap },
      { label: 'Hide until I call you', click: () => hide() },
      { label: 'Settings', click: () => tools.openTown({ view: 'settings' }) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]).popup({ window: body, callback: () => giveFocusBack(body) })
  }

  /** He hangs from the pointer by his hood. */
  function carry(): void {
    if (hidden) return
    legs.carryTo(screen.getCursorScreenPoint())
    run()
    putWindows()
  }

  /** He falls onto the window below him, if there is one, or down to the taskbar, which is his home from then on. */
  function drop(): void {
    if (!legs.held()) return
    const feet = legs.soles()
    const area = ground()
    const window = neighbour(ground())
    const lands = window && feet.x > window.left + 30 && feet.x < window.right - 30 && Math.abs(window.top - feet.y) < 130
    if (lands && window.top - area.top > 110) {
      legs.drop(area.bottom, { window, sit: roomForLegs(window, feet.x), seconds: 10 * 60 })
    } else {
      legs.drop(area.bottom, null)
      home = onGround(feet.x, area)
      writeFileSync(placeFile, JSON.stringify(home))
    }
    run()
  }

  // ── Windows ─────────────────────────────────────────────────────────────

  const floating: BrowserWindowConstructorOptions = {
    show: false,
    icon,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
  }

  function float(window: BrowserWindow): void {
    window.setIgnoreMouseEvents(true)
    window.setAlwaysOnTop(true, 'screen-saver')
    // Alt+F4 would destroy the window for good.
    window.on('close', (event) => {
      if (!quitting) event.preventDefault()
    })
  }

  let quitting = false
  app.on('before-quit', () => {
    quitting = true
  })

  async function load(): Promise<void> {
    body = new BrowserWindow({
      ...floating,
      width: BODY.width,
      height: BODY.height,
      title: 'Buddy',
      // He listens and speaks while his window is hidden, too.
      webPreferences: { ...webPreferences, backgroundThrottling: false },
    })
    float(body)
    keepInside(body, 'buddy')
    body.on('closed', leave)
    app.on('before-quit', leave)
    // The bubble is a second window drawn by the same page, so that he never jumps when it opens and it costs no process.
    body.webContents.setWindowOpenHandler(({ frameName }) =>
      frameName === 'bubble'
        ? {
            action: 'allow',
            overrideBrowserWindowOptions: {
              ...floating,
              width: BUBBLE.width,
              height: BUBBLE.height,
              title: 'Buddy says',
              webPreferences: { ...webPreferences, backgroundThrottling: false },
            },
          }
        : { action: 'deny' },
    )
    body.webContents.on('did-create-window', (window) => {
      bubble = window
      float(window)
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-frame-navigate', (event) => event.preventDefault())
      window.on('blur', () => whileThere(type)(false))
      window.on('closed', () => {
        if (bubble === window) bubble = null
      })
      showBubble()
    })
    await loadPage(body, 'buddy')
    if (gone) return
    putWindows()
    screen.on('display-metrics-changed', settle)
    screen.on('display-added', settle)
    screen.on('display-removed', settle)
    look()
    looker = setInterval(look, SECOND)
  }

  /** The screens changed: he goes where his home is now. */
  function settle(): void {
    home = readHome()
    legs.place(home)
    // Another scaling gives the windows another size.
    body.setSize(BODY.width, BODY.height)
    bubble?.setSize(BUBBLE.width, BUBBLE.height)
    putWindows()
  }

  return {
    load,
    show: whileThere(show),
    look: whileThere(look),
    state: shownState,
    pose,
    touch: whileThere((on: boolean) => touch(on && !letsClicksThrough())),
    carry: whileThere(carry),
    drop: whileThere(drop),
    menu: whileThere(menu),
    type: whileThere(type),
    nap: whileThere(nap),
    hide: whileThere(hide),
    /** For the icon beside the clock. */
    showOrHide: whileThere(() => hide(!sentAway)),
    wakeUp: whileThere(wakeUp),
    bubble: whileThere((on: boolean) => {
      bubbleWanted = on || typing
      showBubble()
    }),
    /** He runs over and leaps into the window that is opening. */
    enterTown: whileThere((door: Point) => {
      if (hidden || !showing || isBusy()) return
      entering = true
      const area = groundAt(door)
      legs.workAt({ x: onGround(door.x, area).x, y: area.bottom - 170 }, door, area)
      run()
    }),
    /** True when he can be seen and is awake, so that he can say something himself. */
    around: () => !hidden && shownState().activity !== 'sleeping',
    /** He walks up and does it at the next good moment. */
    atAGoodMoment: (work: () => void) => void waiting.push({ work, since: Date.now() }),
    window: () => body,
  }
}

export type Companion = ReturnType<typeof createCompanion>
