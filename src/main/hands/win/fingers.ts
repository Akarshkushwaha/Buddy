import koffi from 'koffi'
import { useRealPixels } from './windows'

/** Real mouse and keyboard input. The lab for tests has fingers that only touch windows on its own hidden desktop. */
export interface Fingers {
  click: (x: number, y: number) => Promise<void>
  type: (text: string) => void
  /** Presses keys together: all down in order, then up in reverse. */
  press: (codes: number[]) => void
  wheel: (x: number, y: number, down: boolean) => Promise<void>
  /** An input that does nothing. Windows lets only the process with the latest input change the window in front. */
  nudge: () => void
  /** Changes with every input, whoever made it. */
  lastInput: () => number
  cursor: () => { x: number; y: number }
}

const user32 = koffi.load('user32.dll')

const Mouse = koffi.struct({
  dx: 'long',
  dy: 'long',
  data: 'int32_t',
  flags: 'uint32_t',
  time: 'uint32_t',
  extra: 'uintptr_t',
})
const Key = koffi.struct({ code: 'uint16_t', scan: 'uint16_t', flags: 'uint32_t', time: 'uint32_t', extra: 'uintptr_t' })
const Event = koffi.struct('HandsInput', { type: 'uint32_t', u: koffi.union({ mouse: Mouse, key: Key }) })
const SendInput = user32.func('uint32_t SendInput(uint32_t count, HandsInput *events, int size)')
const SetCursorPos = user32.func('int SetCursorPos(int x, int y)')
const GetCursorPos = user32.func('int GetCursorPos(_Out_ int32_t *point)')
const MapVirtualKeyW = user32.func('uint32_t MapVirtualKeyW(uint32_t code, uint32_t type)')
const LastInput = koffi.struct('HandsLastInput', { size: 'uint32_t', time: 'uint32_t' })
const GetLastInputInfo = user32.func('int GetLastInputInfo(_Inout_ HandsLastInput *info)')

const UP = 2
const UNICODE = 4
const EXTENDED_FLAG = 1
/** Arrows, Home, End, Page Up and Down, Insert, Delete and the Windows key: without the flag they act as the number pad. */
const EXTENDED = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x5b])

const mouse = (flags: number, data = 0) => ({ type: 0, u: { mouse: { dx: 0, dy: 0, data, flags, time: 0, extra: 0 } } })
const key = (code: number, scan: number, flags: number) => ({ type: 1, u: { key: { code, scan, flags, time: 0, extra: 0 } } })

function send(events: (ReturnType<typeof mouse> | ReturnType<typeof key>)[]): void {
  if (SendInput(events.length, events, koffi.sizeof(Event)) !== events.length) {
    throw new Error('Windows does not let me use the mouse and keyboard in this window.')
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function cursor(): { x: number; y: number } {
  const point = new Int32Array(2)
  GetCursorPos(point)
  return { x: point[0]!, y: point[1]! }
}

/** Moves there in a few steps, so that the user sees it coming and buttons notice the mouse. */
async function glide(x: number, y: number): Promise<void> {
  useRealPixels()
  const from = cursor()
  const STEPS = 10
  for (let step = 1; step <= STEPS; step++) {
    const eased = 1 - (1 - step / STEPS) ** 3
    SetCursorPos(Math.round(from.x + (x - from.x) * eased), Math.round(from.y + (y - from.y) * eased))
    await pause(12)
  }
}

const LEFT_DOWN = 0x2
const LEFT_UP = 0x4
const WHEEL = 0x800

export const realFingers: Fingers = {
  click: async (x, y) => {
    await glide(x, y)
    send([mouse(LEFT_DOWN), mouse(LEFT_UP)])
  },
  type: (text) => {
    const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))
    send(units.flatMap((unit) => [key(0, unit, UNICODE), key(0, unit, UNICODE | UP)]))
  },
  press: (codes) => {
    const event = (code: number, up: number) =>
      key(code, MapVirtualKeyW(code, 0), up | (EXTENDED.has(code) ? EXTENDED_FLAG : 0))
    send([...codes.map((code) => event(code, 0)), ...codes.toReversed().map((code) => event(code, UP))])
  },
  wheel: async (x, y, down) => {
    await glide(x, y)
    send([mouse(WHEEL, down ? -600 : 600)])
  },
  nudge: () => send([mouse(0)]),
  lastInput: () => {
    const info = { size: koffi.sizeof(LastInput), time: 0 }
    GetLastInputInfo(info)
    return info.time
  },
  cursor,
}
