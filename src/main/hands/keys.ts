/** Windows' code for each key Buddy may press, by the name the AI uses. */
const CODES: Record<string, number> = {
  ctrl: 0x11, shift: 0x10, alt: 0x12, win: 0x5b,
  enter: 0x0d, tab: 0x09, escape: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  '=': 0xbb, '-': 0xbd, ',': 0xbc, '.': 0xbe, '/': 0xbf,
}
for (let n = 1; n <= 12; n++) CODES[`f${n}`] = 0x6f + n
for (const letter of 'abcdefghijklmnopqrstuvwxyz0123456789') CODES[letter] = letter.toUpperCase().charCodeAt(0)

const OTHER_NAMES: Record<string, string> = {
  control: 'ctrl', return: 'enter', esc: 'escape', del: 'delete', windows: 'win', meta: 'win', plus: '=', '+': '=', minus: '-',
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', pgup: 'pageup', pgdn: 'pagedown', spacebar: 'space',
}
const MODIFIERS = ['ctrl', 'alt', 'shift', 'win']

/** "Shift+Control + t" becomes ["ctrl", "shift", "t"]. Null when a key is unknown or there is not exactly one real key. */
export function readKeys(combination: string): string[] | null {
  const parts = combination
    .toLowerCase()
    .split(/\s*\+\s*(?=.)/)
    .map((part) => OTHER_NAMES[part.trim()] ?? part.trim())
  if (parts.some((part) => !(part in CODES))) return null
  const main = parts.filter((part) => !MODIFIERS.includes(part))
  return main.length === 1 ? [...MODIFIERS.filter((modifier) => parts.includes(modifier)), main[0]!] : null
}

export const codesOf = (keys: string[]): number[] => keys.map((key) => CODES[key]!)

export const showKeys = (keys: string[]): string => keys.map((key) => key[0]!.toUpperCase() + key.slice(1)).join('+')
