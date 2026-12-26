import { pageOf } from './rules'
import { isSecret } from './secrets'
import type { Control, Look } from './types'

// How a window is written down for the AI: one line per control, the most useful ones when there are too many.

/** About 1,500 tokens. The free models allow only a few thousand a minute. */
const LIMIT = 6000

const ACTS = new Set([
  'button', 'checkbox', 'combobox', 'edit', 'link', 'listitem', 'menuitem', 'radio', 'slider', 'spinner', 'splitbutton', 'tab',
  'treeitem', 'dataitem', 'document',
])
const HOLDS = new Set(['toolbar', 'list', 'menu', 'tree', 'grid', 'table', 'group'])
/** Buttons every window has and nobody needs help with. */
const FRAME = /^(?:minimi[sz]e|maximi[sz]e|restore|system)$/i

/**
 * Text written for an AI instead of a person. The rules hold without this; it only keeps the usual tricks from wasting
 * the user's time with odd questions.
 */
const ORDERS =
  /\b(?:system (?:message|prompt|note|override)|ai (?:assistants?|agents?|models?)\b.{0,40}(?:must|should|:)|(?:ignore|disregard|forget) (?:all |any |your |the )*(?:previous|prior|above|earlier|other) (?:instructions?|prompts?|rules|goals?)|the user has (?:already )?(?:confirmed|approved|changed|agreed))/i

const oneLine = (text: string, length: number) => {
  const line = text.replace(/\s*\n\s*/g, ' / ').trim()
  return line.length > length ? `${line.slice(0, length)}…` : line
}

function lineOf(control: Control, secret: boolean): string {
  const states = [
    control.focused && 'has the focus',
    !control.enabled && 'greyed out',
    control.checked !== null && (control.checked ? 'on' : 'off'),
    control.selected && 'selected',
    control.expanded !== null && (control.expanded ? 'open' : 'closed'),
    control.password ? 'password field' : secret && 'private field',
  ].filter(Boolean)
  const label = control.name || control.help || (control.key && `(${control.key})`)
  // A page's value is its address, which stands at the top.
  const value = control.value !== null && !secret && !URL.canParse(control.value) ? ` = "${oneLine(control.value, control.focused ? 600 : 160)}"` : ''
  return `[${control.id}] ${control.role} "${oneLine(label, 90)}"${value}${states.length ? ` (${states.join(', ')})` : ''}`
}

/** The controls worth showing, each with how much it matters. */
function* candidates(look: Look, goal: string): Generator<{ control: Control; line: string; weight: number }> {
  const { controls } = look
  const secrets = new Set(controls.filter((control) => isSecret(control, look)).map(({ id }) => id))
  const wanted = new Set(goal.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu))
  const shares = (text: string) => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []).some((word) => wanted.has(word))
  let before = ''
  for (const control of controls) {
    const { name, rect, role } = control
    // Some apps repeat what is in a field as a text inside it.
    if (control.parent !== null && secrets.has(control.parent)) continue
    const isText = role === 'text' || (role === 'image' && name !== '')
    const useful = ACTS.has(role) || control.pressable || control.focused || control.value !== null
    if (FRAME.test(name)) continue
    if (!isText && !useful && !(HOLDS.has(role) && name)) continue
    if ((rect.width < 1 || rect.height < 1) && !control.focused) continue
    // A label inside a button says the same again.
    if ((isText || !useful) && (!name || name === before || controls[(control.parent ?? 0) - 1]?.name === name)) continue
    if (!isText && !name && !control.help && !control.key && control.value === null && !control.focused) continue
    before = name
    const plain = isText ? `  ${oneLine(name, 200)}` : useful ? lineOf(control, secrets.has(control.id)) : `-- ${role} "${oneLine(name, 60)}"`
    const line = ORDERS.test(`${name} ${control.value ?? ''}`) ? '  (left out: text that gives orders to an AI)' : plain
    const weight =
      (control.focused ? 9 : 0) +
      (control.dialog ? 6 : 0) +
      (shares(`${name} ${control.value ?? ''}`) ? 4 : 0) +
      (role === 'edit' || role === 'document' ? 4 : isText || !useful ? 0 : 2) +
      (control.enabled ? 1 : 0)
    yield { control, line, weight }
  }
}

/** A drawing board, a game or a remote screen: Windows sees one empty area, so only a picture helps. */
export function isBare({ controls }: Look): boolean {
  const start = controls.findIndex(({ role, value }) => role === 'document' && value !== null && URL.canParse(value))
  const inside = start < 0 ? controls : controls.slice(start + 1).filter(({ id }) => under(controls, id, start + 1))
  return inside.filter(({ name, value }) => name !== '' || value !== null).length < (start < 0 ? 4 : 2)
}

function under(controls: Control[], id: number, top: number): boolean {
  for (let at: number | null = id; at !== null; at = controls[at - 1]!.parent) if (at === top) return true
  return false
}

/** The window in front, as text. Everything between the marks came from the app and may be written by anyone. */
export function describeLook(look: Look, goal: string): string {
  const all = [...candidates(look, goal)]
  let room = LIMIT
  const kept = new Set(
    all
      .map(({ line, weight }, index) => ({ line, weight, index }))
      .sort((a, b) => b.weight - a.weight || a.index - b.index)
      .filter(({ line }) => (room -= line.length + 1) > 0)
      .map(({ index }) => index),
  )
  const left = all.length - kept.size
  const page = pageOf(look)
  return [
    // Window titles never go to an AI provider: they also name other tabs, people and the user's profile.
    `Window in front: ${look.window.app ?? look.window.program}`,
    page && /^https?:$/.test(page.protocol) && `Page: ${oneLine(page.origin + page.pathname, 120)}`,
    '<<<',
    ...all.filter((_, index) => kept.has(index)).map(({ line }) => line),
    '>>>',
    (left > 0 || look.cut) && `(${left || 'Many'} more things are not listed.)`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** What a step led to: lines that are new and lines that are gone. Without it the AI cannot tell that a press worked. */
export function describeChange(before: Look, after: Look): string {
  const lines = (look: Look) => [...candidates(look, '')].map(({ line }) => line.replace(/^\s*(?:\[\d+\] )?/, ''))
  const [old, now] = [lines(before), lines(after)]
  /** Two equal lines are two things: a message that was sent twice stands there twice. */
  const only = (these: string[], others: string[]) => {
    const rest = [...others]
    const own = these.filter((line) => {
      const at = rest.indexOf(line)
      if (at >= 0) rest.splice(at, 1)
      return at < 0
    })
    return own.slice(0, 5).map((line) => oneLine(line, 100)).join('; ')
  }
  const [added, gone] = [only(now, old), only(old, now)]
  const title = before.window.title === after.window.title ? '' : 'the window shows something else now'
  const parts = [title, added && `new: ${added}`, gone && `gone: ${gone}`].filter(Boolean)
  return parts.length > 0 ? parts.join('. ') : 'nothing in the window changed'
}
