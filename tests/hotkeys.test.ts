import { describe, expect, it } from 'vitest'
import { heldKeys, keyName, problemWith } from '@/components/settings/hotkeys'
import { defaultSettings } from '../src/main/db/settings'

const press = (key: string, code: string, held = '') => ({
  key,
  code,
  ctrlKey: held.includes('c'),
  altKey: held.includes('a'),
  shiftKey: held.includes('s'),
  metaKey: held.includes('w'),
})

describe('recording a shortcut', () => {
  it.each([
    ['a letter', press('d', 'KeyD'), 'D'],
    ['a letter where the layout moves it', press('a', 'KeyQ'), 'A'],
    ['a letter that Ctrl+Alt turned into a symbol', press('@', 'KeyQ'), 'Q'],
    ['a digit with Shift', press('!', 'Digit1'), '1'],
    ['a numpad digit, which is another key to Windows', press('1', 'Numpad1'), 'num1'],
    ['an arrow', press('ArrowUp', 'ArrowUp'), 'Up'],
    ['a function key', press('F8', 'F8'), 'F8'],
    ['Space', press(' ', 'Space'), 'Space'],
    ['a modifier alone', press('Control', 'ControlLeft'), null],
    ['a key Electron has no name for', press('AudioVolumeUp', 'LaunchApp2'), null],
  ])('names %s', (_, event, name) => expect(keyName(event)).toBe(name))

  it('lists the modifiers in one order', () => {
    expect(heldKeys(press('d', 'KeyD', 'wsac'))).toEqual(['Ctrl', 'Alt', 'Shift', 'Super'])
  })
})

describe('problemWith', () => {
  const check = (keys: string) => problemWith(keys, 'talk', defaultSettings)

  it('needs Ctrl, Alt or the Windows key', () => {
    expect(check('Shift+D')).toMatch(/Add Ctrl, Alt or the Windows key/)
    expect(check('F8')).toMatch(/Add Ctrl/)
    expect(check('Super+J')).toBeNull()
    expect(check('Ctrl+Shift+Space')).toBeNull()
  })
  it('protects what every app needs', () => expect(check('Ctrl+C')).toMatch(/Other apps need Ctrl\+C/))
  it('finds a clash with another Buddy shortcut, but not with itself', () => {
    expect(check('Ctrl+Alt+Q')).toBe('Ctrl+Alt+Q is already the shortcut for "Type to Buddy".')
    expect(check(defaultSettings.talkHotkey)).toBeNull()
  })
})
