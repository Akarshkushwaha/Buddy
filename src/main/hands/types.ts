/** In physical screen pixels, over all monitors. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** One thing in a window, as Windows describes it. */
export interface Control {
  /** Its number in the list this came with. Numbers are only good until the next look. */
  id: number
  role: string
  name: string
  /** What is in a field. Null for things without a value, and always for password fields. */
  value: string | null
  help: string
  /** The name the app's code uses for it. Not shown to the user, but it often says what a nameless button does. */
  key: string
  parent: number | null
  rect: Rect
  enabled: boolean
  focused: boolean
  password: boolean
  readOnly: boolean
  /** Part of a dialog box. */
  dialog: boolean
  checked: boolean | null
  selected: boolean | null
  expanded: boolean | null
  /** Windows can press it without the mouse. */
  pressable: boolean
  scrolls: boolean
}

export interface WindowInfo {
  /** The window handle as text, because it does not fit a number. */
  handle: string
  title: string
  /** The app's name as people say it, or null when Windows does not tell. */
  app: string | null
  /** The program file, e.g. "chrome.exe". */
  program: string
  className: string
  rect: Rect
}

export interface Look {
  window: WindowInfo
  controls: Control[]
  /** The window has more than was read. */
  cut: boolean
  /** A JPEG of the window, scaled down, when it was asked for. */
  picture: { jpeg: string; width: number; height: number } | null
}

/** `name` is what the control was called when the rules allowed it. If it is called something else now, nothing happens. */
export type Move =
  | { kind: 'press'; id: number; name: string }
  | { kind: 'focus'; id: number; name: string }
  | { kind: 'setText'; id: number; name: string; text: string }
  | { kind: 'type'; text: string }
  | { kind: 'keys'; keys: string[] }
  | { kind: 'scroll'; id: number | null; down: boolean }
  | { kind: 'click'; x: number; y: number }

/** The eyes and fingers. The real one is a helper process; tests have a pretend one. */
export interface Desk {
  /** Reads the window in front. Null when there is none, or only Buddy's own. */
  look: (withPicture: boolean) => Promise<Look | null>
  /** Which window is in front, without reading it. */
  front: () => Promise<WindowInfo | null>
  /** Does one thing in the given window, and nothing at all when another window is in front by then. */
  act: (window: string, move: Move) => Promise<void>
  /** Stops typing in the middle of a text. */
  stop: () => Promise<void>
  /** The windows that are open, the one in front first. */
  windows: () => Promise<WindowInfo[]>
  /** Brings a window to the front. */
  activate: (window: string) => Promise<void>
  /** How the user used the mouse or keyboard since the last call to `resume`. */
  touched: () => Promise<'no' | 'mouse' | 'keys'>
  /** A number that is new whenever anything was copied. What was copied is never read. */
  clipboard: () => Promise<number>
  /** From now on, what the user does counts as taking over again. */
  resume: () => Promise<void>
}
