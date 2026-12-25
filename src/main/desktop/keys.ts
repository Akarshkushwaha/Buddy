/** Windows virtual-key codes for the key names Electron uses in shortcuts. */
const CODES: Record<string, number> = {
  backspace: 0x08, tab: 0x09, return: 0x0d, enter: 0x0d, escape: 0x1b, esc: 0x1b, space: 0x20,
  pageup: 0x21, pagedown: 0x22, end: 0x23, home: 0x24, left: 0x25, up: 0x26, right: 0x27, down: 0x28,
  printscreen: 0x2c, insert: 0x2d, delete: 0x2e, capslock: 0x14, numlock: 0x90, scrolllock: 0x91,
  nummult: 0x6a, numadd: 0x6b, numsub: 0x6d, numdec: 0x6e, numdiv: 0x6f,
  ';': 0xba, '=': 0xbb, plus: 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0,
  '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde,
}

/** The key a shortcut ends with, e.g. D for Ctrl+Alt+D. 0 when it is unknown; no key ever reports that as held. */
export function virtualKey(accelerator: string): number {
  const name = accelerator.split('+').at(-1)!.trim().toLowerCase()
  if (/^[a-z0-9]$/.test(name)) return name.toUpperCase().charCodeAt(0)
  const numbered = /^(f|num)(\d{1,2})$/.exec(name)
  if (numbered) return (numbered[1] === 'f' ? 0x6f : 0x60) + Number(numbered[2])
  return CODES[name] ?? 0
}
