import { basename } from 'node:path'
import koffi from 'koffi'
import { appOf, programOf } from '../../desktop/win32'
import type { Rect, WindowInfo } from '../types'
import type { Pointer } from './com'

const user32 = koffi.load('user32.dll')
const dwmapi = koffi.load('dwmapi.dll')

const GetForegroundWindow = user32.func('void *GetForegroundWindow()')
const GetTopWindow = user32.func('void *GetTopWindow(void *parent)')
const GetWindow = user32.func('void *GetWindow(void *window, uint32_t which)')
const GetAncestor = user32.func('void *GetAncestor(void *window, uint32_t which)')
const IsWindowVisible = user32.func('int IsWindowVisible(void *window)')
const IsIconic = user32.func('int IsIconic(void *window)')
const ShowWindow = user32.func('int ShowWindow(void *window, int how)')
const SetForegroundWindow = user32.func('int SetForegroundWindow(void *window)')
const GetWindowLongW = user32.func('int32_t GetWindowLongW(void *window, int index)')
const GetWindowTextW = user32.func('int GetWindowTextW(void *window, _Out_ uint16_t *text, int size)')
const GetClassNameW = user32.func('int GetClassNameW(void *window, _Out_ uint16_t *text, int size)')
const GetWindowThreadProcessId = user32.func('uint32_t GetWindowThreadProcessId(void *window, _Out_ uint32_t *pid)')
const GetWindowRect = user32.func('int GetWindowRect(void *window, _Out_ int32_t *edges)')
const SetThreadDpiAwarenessContext = user32.func('void *SetThreadDpiAwarenessContext(intptr_t context)')
const DwmGetWindowAttribute = dwmapi.func(
  'int32_t DwmGetWindowAttribute(void *window, uint32_t attribute, _Out_ uint32_t *value, uint32_t size)',
)

const PER_MONITOR_AWARE_V2 = -4
/** Without this Windows would give this process scaled positions, wrong on a 150 % screen. */
export const useRealPixels = (): void => {
  SetThreadDpiAwarenessContext(PER_MONITOR_AWARE_V2)
}

/** The desktop, the taskbar and other parts of Windows that are not apps. */
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow'])
const NEXT = 2
const OWNER = 4

const wide = (read: typeof GetWindowTextW, window: Pointer): string => {
  const buffer = new Uint16Array(512)
  const length: number = read(window, buffer, buffer.length)
  return Buffer.from(buffer.buffer, 0, length * 2).toString('utf16le')
}

export function rectOf(window: Pointer): Rect {
  const edges = new Int32Array(4)
  GetWindowRect(window, edges)
  const [left, top, right, bottom] = edges as unknown as [number, number, number, number]
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function pidOf(window: Pointer): number {
  const pid: [number] = [0]
  GetWindowThreadProcessId(window, pid)
  return pid[0]
}

/** A Store app that was closed, or a window on another virtual desktop, still counts as visible for Windows. */
function isOnThisDesktop(window: Pointer): boolean {
  const cloaked: [number] = [0]
  const CLOAKED = 14
  return DwmGetWindowAttribute(window, CLOAKED, cloaked, 4) !== 0 || cloaked[0] === 0
}

/** Overlays, tooltips and palettes: windows that never are the one the user works in. */
const isExtra = (window: Pointer): boolean => {
  const EXSTYLE = -20
  const TOOLWINDOW_OR_NOACTIVATE = 0x80 | 0x8000000
  return (GetWindowLongW(window, EXSTYLE) & TOOLWINDOW_OR_NOACTIVATE) !== 0
}

function* allWindows(): Generator<Pointer> {
  for (let window: Pointer | null = GetTopWindow(null); window; window = GetWindow(window, NEXT)) yield window
}

/** All windows a user would call an app's window, the one on top first. */
export function appWindows(ownPid: number): Pointer[] {
  const isApp = (window: Pointer): boolean => {
    if (!IsWindowVisible(window) || isExtra(window) || pidOf(window) === ownPid || !wide(GetWindowTextW, window)) return false
    return isOnThisDesktop(window) && !SHELL.has(wide(GetClassNameW, window))
  }
  return [...allWindows()].filter(isApp)
}

/** The window the user works in, never one of Buddy's own: when he is in front, it is the one behind him. */
export function frontWindow(ownPid: number): Pointer | null {
  const front: Pointer | null = GetForegroundWindow()
  // The desktop or taskbar in front means that the user works in no window.
  if (front && pidOf(front) !== ownPid) return SHELL.has(wide(GetClassNameW, front)) ? null : front
  return appWindows(ownPid).find((window) => !IsIconic(window)) ?? null
}

/** Open menus and drop-down lists are windows of their own. The one on top comes first. */
export function popupsOf(window: Pointer): Pointer[] {
  const pid = pidOf(window)
  const belongs = (popup: Pointer): boolean => {
    if (popup === window || pidOf(popup) !== pid || !IsWindowVisible(popup) || !isOnThisDesktop(popup)) return false
    const { width, height } = rectOf(popup)
    if (width < 8 || height < 8) return false
    const MENU = '#32768'
    if (wide(GetClassNameW, popup) === MENU) return true
    for (let owner: Pointer | null = GetWindow(popup, OWNER); owner; owner = GetWindow(owner, OWNER)) {
      if (owner === window) return true
    }
    return false
  }
  return [...allWindows()].filter(belongs).slice(0, 4)
}

export function describeWindow(window: Pointer): WindowInfo {
  const title = wide(GetWindowTextW, window)
  return {
    handle: String(window),
    title,
    app: appOf(window, title),
    program: basename(programOf(window) ?? '').toLowerCase(),
    className: wide(GetClassNameW, window),
    rect: rectOf(window),
  }
}

/** The app window that a window, or something inside it, belongs to. */
export function rootOf(window: Pointer): Pointer {
  const ROOT_OWNER = 3
  return GetAncestor(window, ROOT_OWNER) ?? window
}

export function bringForward(window: Pointer): void {
  const RESTORE = 9
  if (IsIconic(window)) ShowWindow(window, RESTORE)
  if (GetForegroundWindow() !== window) SetForegroundWindow(window)
}
