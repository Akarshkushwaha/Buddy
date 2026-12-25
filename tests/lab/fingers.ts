import koffi from 'koffi'
import type { Pointer } from '../../src/main/hands/win/com'
import type { Fingers } from '../../src/main/hands/win/fingers'
import { frontWindow } from '../../src/main/hands/win/windows'

// Windows takes real mouse and keyboard input only on the desktop the user sees. On the hidden one these fingers hand the
// same messages to the window directly, so they can never reach an app of the user.

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')

const Point = koffi.struct('LabPoint', { x: 'long', y: 'long' })
const WindowFromPoint = user32.func('WindowFromPoint', 'void *', [Point])
const ScreenToClient = user32.func('int ScreenToClient(void *window, _Inout_ LabPoint *point)')
const PostMessageW = user32.func('int PostMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)')
const GetWindowThreadProcessId = user32.func('uint32_t GetWindowThreadProcessId(void *window, void *pid)')
const AttachThreadInput = user32.func('int AttachThreadInput(uint32_t from, uint32_t to, int on)')
const GetFocus = user32.func('void *GetFocus()')
const SetFocus = user32.func('void *SetFocus(void *window)')
const GetKeyboardState = user32.func('int GetKeyboardState(_Out_ uint8_t *state)')
const SetKeyboardState = user32.func('int SetKeyboardState(const uint8_t *state)')
const MapVirtualKeyW = user32.func('uint32_t MapVirtualKeyW(uint32_t code, uint32_t type)')
const GetCurrentThreadId = kernel32.func('uint32_t GetCurrentThreadId()')

const MOUSEMOVE = 0x200
const LEFT_DOWN = 0x201
const LEFT_UP = 0x202
const WHEEL = 0x20a
const KEY_DOWN = 0x100
const KEY_UP = 0x101
const CHAR = 0x102

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const pack = (x: number, y: number) => ((y & 0xffff) << 16) | (x & 0xffff)

const attached = new Set<number>()

/** The control with the keyboard in the window in front. */
function focused(): Pointer {
  const window = frontWindow(process.pid)
  if (!window) throw new Error('No window on the hidden desktop.')
  const thread: number = GetWindowThreadProcessId(window, null)
  if (!attached.has(thread)) {
    AttachThreadInput(GetCurrentThreadId(), thread, 1)
    attached.add(thread)
  }
  const focus: Pointer | null = GetFocus()
  if (focus) return focus
  SetFocus(window)
  return (GetFocus() as Pointer | null) ?? window
}

let cursor = { x: 0, y: 0 }
let inputs = 0
/** Set by the lab to play a user who grabs the mouse or presses a key. */
export const pretend = {
  mouse: () => {
    inputs++
    cursor = { x: cursor.x + 40, y: cursor.y }
  },
  key: () => void inputs++,
}

export const labFingers: Fingers = {
  click: async (x, y) => {
    const window: Pointer = WindowFromPoint({ x, y })
    const at = { x, y }
    ScreenToClient(window, at)
    PostMessageW(window, MOUSEMOVE, 0, pack(at.x, at.y))
    await pause(40)
    PostMessageW(window, LEFT_DOWN, 1, pack(at.x, at.y))
    PostMessageW(window, LEFT_UP, 0, pack(at.x, at.y))
    cursor = { x, y }
    inputs++
    await pause(60)
  },
  type: (text) => {
    const window = focused()
    for (let i = 0; i < text.length; i++) PostMessageW(window, CHAR, text.charCodeAt(i), 1)
    inputs++
  },
  press: (codes) => {
    const window = focused()
    const state = new Uint8Array(256)
    GetKeyboardState(state)
    const held = Uint8Array.from(state)
    const main = codes.at(-1)!
    for (const code of codes.slice(0, -1)) held[code] = 0x80
    SetKeyboardState(held)
    PostMessageW(window, KEY_DOWN, main, (MapVirtualKeyW(main, 0) << 16) | 1)
    PostMessageW(window, KEY_UP, main, (MapVirtualKeyW(main, 0) << 16) | 0xc0000001 | 0)
    // The app reads the state when it takes the message, a moment later.
    const until = Date.now() + 80
    while (Date.now() < until);
    SetKeyboardState(state)
    inputs++
  },
  wheel: async (x, y, down) => {
    const window: Pointer = WindowFromPoint({ x, y })
    PostMessageW(window, WHEEL, ((down ? -600 : 600) << 16) >>> 0, pack(x, y))
    inputs++
    await pause(60)
  },
  nudge: () => {},
  lastInput: () => inputs,
  cursor: () => cursor,
}
