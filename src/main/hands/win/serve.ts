import koffi from 'koffi'
import { codesOf } from '../keys'
import { isSecret } from '../secrets'
import type { Desk, Look, Move, Rect } from '../types'
import type { Pointer } from './com'
import type { Fingers } from './fingers'
import { photograph } from './picture'
import { fill, focus, place, press, read, scrollBy } from './uia'
import { appWindows, bringForward, describeWindow, frontWindow, popupsOf, rectOf, rootOf, useRealPixels } from './windows'

const user32 = koffi.load('user32.dll')
const Point = koffi.struct({ x: 'long', y: 'long' })
const GetClipboardSequenceNumber = user32.func('uint32_t GetClipboardSequenceNumber()')
const WindowFromPoint = user32.func('WindowFromPoint', 'void *', [Point])

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const ANOTHER = 'Another window is in front now.'
const TAKEN = 'You used the mouse or keyboard.'

const middle = ({ x, y, width, height }: Rect) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) })

/** Everything that touches Windows. It runs in a process of its own, so that a window that hangs cannot freeze Buddy. */
export function createDesk(ownPid: number, fingers: Fingers): Desk {
  useRealPixels()
  /** Browsers and Electron apps describe their pages only once somebody asked for the first time. */
  const awake = new Set<Pointer>()
  let mine = fingers.lastInput()
  let left = fingers.cursor()
  let stopped = false
  /** While he uses the mouse and keyboard himself, their latest use is his. */
  let acting = false

  const settle = async () => {
    await pause(30)
    mine = fingers.lastInput()
    left = fingers.cursor()
  }

  const checkFront = (window: Pointer) => {
    if (frontWindow(ownPid) !== window) throw new Error(ANOTHER)
  }

  async function clickAt(window: Pointer, x: number, y: number): Promise<void> {
    const hit: Pointer | null = WindowFromPoint({ x, y })
    if (!hit || rootOf(hit) !== rootOf(window)) throw new Error('Something else covers that spot.')
    await fingers.click(x, y)
    await settle()
  }

  async function type(window: Pointer, text: string): Promise<void> {
    const PIECE = 16
    stopped = false
    for (let at = 0; at < text.length; at += PIECE) {
      // Looked at before every piece, so that not even half a word lands in a window the user just switched to.
      checkFront(window)
      if (stopped || fingers.lastInput() !== mine) throw new Error(TAKEN)
      fingers.type(text.slice(at, at + PIECE))
      await settle()
    }
  }

  async function look(withPicture: boolean): Promise<Look | null> {
    const window = frontWindow(ownPid)
    if (!window) return null
    const all = () => [...popupsOf(window), window]
    let seen = read(all())
    const isPage = describeWindow(window).className.startsWith('Chrome_')
    if (isPage && !awake.has(window)) {
      const WAITS = 6
      for (let n = 0, before = 0; n < WAITS && (n < 2 || seen.controls.length !== before); n++) {
        before = seen.controls.length
        await pause(200)
        seen = read(all())
      }
      awake.add(window)
    }
    const secret = seen.controls.filter((control) => isSecret(control, seen)).map((control) => control.rect)
    return {
      ...seen,
      window: describeWindow(window),
      picture: withPicture ? photograph([window, ...popupsOf(window).toReversed()], secret) : null,
    }
  }

  async function act(handle: string, move: Move): Promise<void> {
    const window = BigInt(handle)
    checkFront(window)
    switch (move.kind) {
      case 'press': {
        if (press(move.id, move.name)) return
        const { x, y } = middle(place(move.id, move.name))
        return clickAt(window, x, y)
      }
      case 'focus':
        return focus(move.id, move.name)
      case 'setText':
        if (!fill(move.id, move.name, move.text)) throw new Error('That field only takes typing.')
        return
      case 'type':
        return type(window, move.text)
      case 'keys':
        fingers.press(codesOf(move.keys))
        return settle()
      case 'click':
        return clickAt(window, move.x, move.y)
      case 'scroll': {
        if (move.id !== null && scrollBy(move.id, move.down)) return
        const { x, y } = middle(rectOf(window))
        await fingers.wheel(x, y, move.down)
        return settle()
      }
    }
  }

  return {
    look,
    act: async (window, move) => {
      acting = true
      try {
        await act(window, move)
      } finally {
        acting = false
      }
    },
    front: async () => {
      const window = frontWindow(ownPid)
      return window ? describeWindow(window) : null
    },
    stop: async () => {
      stopped = true
    },
    windows: async () => appWindows(ownPid).map(describeWindow),
    activate: async (window) => {
      if (frontWindow(ownPid) === BigInt(window)) return
      fingers.nudge()
      bringForward(BigInt(window))
      await settle()
    },
    touched: async () => {
      if (acting || fingers.lastInput() === mine) return 'no'
      const { x, y } = fingers.cursor()
      return x !== left.x || y !== left.y ? 'mouse' : 'keys'
    },
    clipboard: async () => GetClipboardSequenceNumber() as number,
    resume: settle,
  }
}
