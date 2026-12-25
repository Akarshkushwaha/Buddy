import { basename } from 'node:path'
import koffi from 'koffi'

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const version = koffi.load('version.dll')
const dwmapi = koffi.load('dwmapi.dll')

const GetForegroundWindow = user32.func('void *GetForegroundWindow()')
const GetWindowTextW = user32.func('int GetWindowTextW(void *window, _Out_ uint16_t *text, int size)')
const GetWindowThreadProcessId = user32.func('uint32_t GetWindowThreadProcessId(void *window, _Out_ uint32_t *pid)')
const GetAsyncKeyState = user32.func('int16_t GetAsyncKeyState(int key)')
const MapVirtualKeyW = user32.func('uint32_t MapVirtualKeyW(uint32_t code, uint32_t type)')
const GetClassNameW = user32.func('int GetClassNameW(void *window, _Out_ uint16_t *name, int size)')
const SetForegroundWindow = user32.func('int SetForegroundWindow(void *window)')
const SetWindowPos = user32.func(
  'int SetWindowPos(void *window, void *after, int x, int y, int width, int height, uint32_t flags)',
)
const MonitorFromWindow = user32.func('void *MonitorFromWindow(void *window, uint32_t flags)')
const Rect = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
const MonitorInfo = koffi.struct('MONITORINFO', { cbSize: 'uint32_t', monitor: Rect, work: Rect, flags: 'uint32_t' })
const GetWindowRect = user32.func('int GetWindowRect(void *window, _Out_ RECT *rect)')
const GetMonitorInfoW = user32.func('int GetMonitorInfoW(void *monitor, _Inout_ MONITORINFO *info)')
const GetTopWindow = user32.func('void *GetTopWindow(void *parent)')
const GetWindow = user32.func('void *GetWindow(void *window, uint32_t command)')
const IsWindowVisible = user32.func('int IsWindowVisible(void *window)')
const IsIconic = user32.func('int IsIconic(void *window)')
const GetWindowLongPtrW = user32.func('intptr_t GetWindowLongPtrW(void *window, int index)')
const SendMessageTimeoutW = user32.func(
  'intptr_t SendMessageTimeoutW(void *window, uint32_t message, uintptr_t w, intptr_t l, uint32_t flags, uint32_t timeout, _Out_ uintptr_t *result)',
)
const DwmGetFrame = dwmapi.func('DwmGetWindowAttribute', 'int', ['void *', 'uint32_t', koffi.out(koffi.pointer(Rect)), 'uint32_t'])
const DwmGetNumber = dwmapi.func('DwmGetWindowAttribute', 'int', ['void *', 'uint32_t', koffi.out(koffi.pointer('uint32_t')), 'uint32_t'])
const OpenProcess = kernel32.func('void *OpenProcess(uint32_t access, int inherit, uint32_t pid)')
const CloseHandle = kernel32.func('int CloseHandle(void *handle)')
const QueryFullProcessImageNameW = kernel32.func(
  'int QueryFullProcessImageNameW(void *process, uint32_t flags, _Out_ uint16_t *path, _Inout_ uint32_t *size)',
)
const GetFileVersionInfoSizeW = version.func(
  'uint32_t GetFileVersionInfoSizeW(const char16_t *file, _Out_ uint32_t *unused)',
)
const GetFileVersionInfoW = version.func(
  'int GetFileVersionInfoW(const char16_t *file, uint32_t unused, uint32_t size, _Out_ void *data)',
)
const VerQueryValueW = version.func(
  'int VerQueryValueW(void *data, const char16_t *name, _Out_ void **value, _Out_ uint32_t *length)',
)

const KeyboardInput = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16_t',
  wScan: 'uint16_t',
  dwFlags: 'uint32_t',
  time: 'uint32_t',
  dwExtraInfo: 'uintptr_t',
})
// Never sent, but it is the largest member and so gives INPUT its size.
const MouseInput = koffi.struct('MOUSEINPUT', {
  dx: 'long',
  dy: 'long',
  mouseData: 'uint32_t',
  dwFlags: 'uint32_t',
  time: 'uint32_t',
  dwExtraInfo: 'uintptr_t',
})
const Input = koffi.struct('INPUT', { type: 'uint32_t', u: koffi.union({ mi: MouseInput, ki: KeyboardInput }) })
const SendInput = user32.func('uint32_t SendInput(uint32_t count, INPUT *inputs, int size)')

/** Names people use, where the file's own description is longer or says something else. */
const NAMES: Record<string, string> = {
  code: 'VS Code',
  chrome: 'Chrome',
  msedge: 'Edge',
  devenv: 'Visual Studio',
  explorer: 'File Explorer',
  mintty: 'Git Bash',
  windowsterminal: 'Terminal',
  winword: 'Word',
  excel: 'Excel',
  powerpnt: 'PowerPoint',
  outlook: 'Outlook',
}

export interface Foreground {
  handle: bigint
  title: string
  /** Null when Windows does not let us see which program it is. */
  app: string | null
}

const names = new Map<string, string>()

function wideText(buffer: Uint16Array, length: number): string {
  return Buffer.from(buffer.buffer, buffer.byteOffset, length * 2).toString('utf16le')
}

/** The program file a window belongs to, with its path. */
export function programOf(window: bigint): string | null {
  const pid = [0]
  GetWindowThreadProcessId(window, pid)
  const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
  const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0])
  if (!handle) return null
  try {
    const path = new Uint16Array(1024)
    const size = [path.length]
    return QueryFullProcessImageNameW(handle, 0, path, size) ? wideText(path, size[0]!) : null
  } finally {
    CloseHandle(handle)
  }
}

/** The description a program carries in its file, e.g. "Microsoft Teams". */
function describe(file: string): string | null {
  const size: number = GetFileVersionInfoSizeW(file, [0])
  if (!size) return null
  const data = Buffer.alloc(size)
  if (!GetFileVersionInfoW(file, 0, size, data)) return null
  const value: bigint[] = [0n]
  if (!VerQueryValueW(data, '\\VarFileInfo\\Translation', value, [0]) || !value[0]) return null
  const translation = koffi.decode(value[0], 'uint16_t', 2) as number[]
  const code = [...translation].map((part) => part.toString(16).padStart(4, '0')).join('')
  if (!VerQueryValueW(data, `\\StringFileInfo\\${code}\\FileDescription`, value, [0]) || !value[0]) return null
  return koffi.decode.string16(value[0])?.trim() || null
}

function nameOf(program: string): string {
  const known = names.get(program)
  if (known) return known
  const file = basename(program).replace(/\.exe$/i, '')
  const name = NAMES[file.toLowerCase()] ?? describe(program) ?? file
  names.set(program, name)
  return name
}

/** The name people use for the app a window belongs to. Null when Windows does not let us see it. */
export function appOf(window: bigint, title: string): string | null {
  const program = programOf(window)
  // Store apps all run inside this host; their name ends the title.
  const hosted = program !== null && basename(program).toLowerCase() === 'applicationframehost.exe'
  return hosted ? title.split(' - ').at(-1) || null : program && nameOf(program)
}

/** The window the user is working in, or null when there is none (locked screen, switching). */
export function foreground(): Foreground | null {
  const handle: bigint | null = GetForegroundWindow()
  if (!handle) return null
  const text = new Uint16Array(512)
  const title = wideText(text, GetWindowTextW(handle, text, text.length))
  return { handle, title, app: appOf(handle, title) }
}

/** The desktop itself fills the screen too, but it is not an app. */
const DESKTOP = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd'])

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** What is seen of a window in real pixels, without its invisible borders. Null when it is closed, minimized or hidden. */
export function frameOf(window: bigint): Box | null {
  const DWMWA_EXTENDED_FRAME_BOUNDS = 9
  if (!IsWindowVisible(window) || IsIconic(window)) return null
  const rect = {} as Box
  return DwmGetFrame(window, DWMWA_EXTENDED_FRAME_BOUNDS, rect, koffi.sizeof(Rect)) === 0 ? rect : null
}

/** The apps' windows on the screen, front to back. Only where they are: nothing about what they are or show. */
export function windowsOnScreen(): (Box & { id: bigint })[] {
  const GW_HWNDNEXT = 2
  const GWL_EXSTYLE = -20
  const WS_EX_TRANSPARENT = 0x20
  const DWMWA_CLOAKED = 14
  const found: (Box & { id: bigint })[] = []
  for (let id: bigint | null = GetTopWindow(null); id; id = GetWindow(id, GW_HWNDNEXT)) {
    const frame = frameOf(id)
    // Tooltips, badges and the like are no ground to stand on.
    if (!frame || frame.right - frame.left < 200 || frame.bottom - frame.top < 100) continue
    // Overlays that let clicks through are not really there, and neither are apps that Windows keeps out of sight.
    if (Number(GetWindowLongPtrW(id, GWL_EXSTYLE)) & WS_EX_TRANSPARENT) continue
    const cloaked = [0]
    DwmGetNumber(id, DWMWA_CLOAKED, cloaked, 4)
    const pid = [0]
    GetWindowThreadProcessId(id, pid)
    if (cloaked[0] || pid[0] === process.pid) continue
    const name = new Uint16Array(64)
    if (!DESKTOP.has(wideText(name, GetClassNameW(id, name, name.length)))) found.push({ id, ...frame })
  }
  return found
}

/** Asks the window whether this real pixel is an empty part of its title bar: no tab, button or field. */
export function isEmptyTitleBar(window: bigint, x: number, y: number): boolean {
  const WM_NCHITTEST = 0x84
  const HTCAPTION = 2
  const SMTO_ABORTIFHUNG = 2
  const result = [0]
  const place = ((y & 0xffff) << 16) | (x & 0xffff)
  return SendMessageTimeoutW(window, WM_NCHITTEST, 0, place, SMTO_ABORTIFHUNG, 40, result) !== 0 && Number(result[0]) === HTCAPTION
}

/** A film, game or presentation covers the whole screen, taskbar included. */
export function isFullScreenInFront(): boolean {
  const window: bigint | null = GetForegroundWindow()
  if (!window) return false
  const rect = {} as Box
  const info = { cbSize: koffi.sizeof(MonitorInfo) } as { cbSize: number; monitor: Box }
  const MONITOR_DEFAULTTONEAREST = 2
  if (!GetWindowRect(window, rect) || !GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), info)) return false
  const { monitor } = info
  // A maximized window is a few pixels larger than the screen, so only an exact fit counts.
  const fits = (['left', 'top', 'right', 'bottom'] as const).every((side) => rect[side] === monitor[side])
  if (!fits) return false
  const name = new Uint16Array(64)
  return !DESKTOP.has(wideText(name, GetClassNameW(window, name, name.length)))
}

/** Gives the keyboard back to the window that had it. Windows allows it only while one of ours has it. */
export const bringToFront = (window: bigint): boolean => SetForegroundWindow(window) !== 0

const SWP_NOSIZE = 0x1
const SWP_NOMOVE = 0x2
const SWP_NOZORDER = 0x4
const SWP_NOACTIVATE = 0x10

/** Moves a window to a real pixel without touching its size. Electron's own way rounds the size differently at each place. */
export function moveWindow(window: bigint, x: number, y: number): void {
  SetWindowPos(window, null, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE)
}

/** Puts a window in front of everything, or directly behind another one. */
export function stack(window: bigint, behind: bigint | null): void {
  const HWND_TOPMOST = -1n
  const HWND_NOTOPMOST = -2n
  const flags = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE
  SetWindowPos(window, behind ? HWND_NOTOPMOST : HWND_TOPMOST, 0, 0, 0, 0, flags)
  if (behind) SetWindowPos(window, behind, 0, 0, 0, 0, flags)
}

export const isKeyDown = (vk: number): boolean => GetAsyncKeyState(vk) < 0

const VK = { control: 0x11, v: 0x56, held: [0xa4, 0xa5, 0xa0, 0xa1, 0x5b, 0x5c] }
/** Right Alt, the Windows keys and the media keys carry the extended flag on a real keyboard. */
const EXTENDED = new Set([0xa5, 0x5b, 0x5c, 0xad, 0xae, 0xaf, 0xb0, 0xb1, 0xb2, 0xb3])

function key(vk: number, up: boolean) {
  const flags = (EXTENDED.has(vk) ? 1 : 0) | (up ? 2 : 0)
  return { type: 1, u: { ki: { wVk: vk, wScan: MapVirtualKeyW(vk, 0), dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
}

function press(keys: ReturnType<typeof key>[]): void {
  if (SendInput(keys.length, keys, koffi.sizeof(Input)) !== keys.length) {
    throw new Error('Windows did not accept the key press.')
  }
}

/** Presses Ctrl+V in the window in front. */
export function sendPaste(): void {
  // Ctrl goes down first: letting go of Alt or the Windows key on its own would open a menu.
  const release = VK.held.filter(isKeyDown).map((vk) => key(vk, true))
  press([key(VK.control, false), ...release, key(VK.v, false), key(VK.v, true), key(VK.control, true)])
}

export function pressKey(vk: number, times = 1): void {
  press(Array.from({ length: times }, () => [key(vk, false), key(vk, true)]).flat())
}
