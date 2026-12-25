import { isSecret } from '../secrets'
import type { Control, Rect } from '../types'
import { create, free, getter, method, number, type Pointer, text, variant, withString } from './com'

// Windows UI Automation: what screen readers use. It reads the controls of a window and presses them without the mouse.

const PROPERTY = {
  controlType: 30003,
  name: 30005,
  hasKeyboardFocus: 30008,
  isEnabled: 30010,
  automationId: 30011,
  helpText: 30013,
  isPassword: 30019,
  isOffscreen: 30022,
  rectangle: 30001,
  isExpandCollapse: 30028,
  isInvoke: 30031,
  isScroll: 30034,
  isSelectionItem: 30036,
  isText: 30040,
  isToggle: 30041,
  isValue: 30043,
  isReadOnly: 30046,
  expandState: 30070,
  isSelected: 30079,
  toggleState: 30086,
  isDialog: 30174,
}
const VALUE = 30045

const PATTERN = {
  invoke: 10000,
  value: 10002,
  scroll: 10004,
  expand: 10005,
  select: 10010,
  text: 10014,
  toggle: 10015,
  scrollItem: 10017,
  legacy: 10018,
}

const ROLES: Record<number, string> = {
  50000: 'button', 50002: 'checkbox', 50003: 'combobox', 50004: 'edit', 50005: 'link', 50006: 'image', 50007: 'listitem',
  50008: 'list', 50009: 'menu', 50010: 'menubar', 50011: 'menuitem', 50013: 'radio', 50015: 'slider', 50016: 'spinner',
  50017: 'statusbar', 50018: 'tabs', 50019: 'tab', 50020: 'text', 50021: 'toolbar', 50023: 'tree', 50024: 'treeitem',
  50025: 'custom', 50026: 'group', 50028: 'grid', 50029: 'dataitem', 50030: 'document', 50031: 'splitbutton', 50032: 'window',
  50033: 'pane', 50034: 'header', 50035: 'headeritem', 50036: 'table', 50037: 'titlebar',
}

const elementFromHandle = getter('ElementFromHandleBuildCache', 10, ['void *', 'void *'])
const controlViewCondition = getter('get_ControlViewCondition', 18)
const createCacheRequest = getter('CreateCacheRequest', 20)
// A VARIANT goes by reference in the 64-bit calling convention, also where the header says by value.
const createPropertyCondition = getter('CreatePropertyCondition', 23, ['int32_t', 'const uint8_t *'])
const createAndCondition = getter('CreateAndCondition', 25, ['void *', 'void *'])
const putAutoSetFocus = method('put_AutoSetFocus', 59, ['int32_t'])
const putConnectionTimeout = method('put_ConnectionTimeout', 61, ['uint32_t'])
const putTransactionTimeout = method('put_TransactionTimeout', 63, ['uint32_t'])

const addProperty = method('AddProperty', 3, ['int32_t'])
const putTreeScope = method('put_TreeScope', 7, ['int32_t'])
const putTreeFilter = method('put_TreeFilter', 9, ['void *'])

const setFocus = method('SetFocus', 3)
const currentProperty = variant('GetCurrentPropertyValue', 10)
const cachedProperty = variant('GetCachedPropertyValue', 12)
const currentPattern = getter('GetCurrentPattern', 16, ['int32_t'])
const cachedChildren = getter('GetCachedChildren', 19)
const currentName = text('get_CurrentName', 23)
const currentIsPassword = number('get_CurrentIsPassword', 35)
const cachedName = text('get_CachedName', 55)
const cachedAutomationId = text('get_CachedAutomationId', 61)
const cachedHelpText = text('get_CachedHelpText', 63)
const currentRectangle = method('get_CurrentBoundingRectangle', 43, ['_Out_ int32_t *'])
const cachedRectangle = method('get_CachedBoundingRectangle', 75, ['_Out_ int32_t *'])

const arrayLength = number('get_Length', 3)
const arrayElement = getter('GetElement', 4, ['int32_t'])

const invoke = method('Invoke', 3)
const setValue = method('SetValue', 3, ['void *'])
const toggle = method('Toggle', 3)
const select = method('Select', 3)
const selectAs = method('Select', 3, ['int32_t'])
const expand = method('Expand', 3)
const collapse = method('Collapse', 4)
const scroll = method('Scroll', 3, ['int32_t', 'int32_t'])
const scrollIntoView = method('ScrollIntoView', 3)
const visibleRanges = getter('GetVisibleRanges', 6)
const rangeText = text('GetText', 12, ['int32_t'])

const NAME_LIMIT = 200
/** A window may hold thousands of controls. Beyond this the list is of no use to anyone. */
const MAX_CONTROLS = 1500
const MAX_VALUES = 40
const VALUE_LIMIT = 700

const HAS_VALUE = new Set(['edit', 'combobox', 'document', 'spinner', 'slider'])

let shared: { automation: Pointer; request: Pointer } | null = null

function start() {
  if (shared) return shared
  const automation = create('e22ad333-b25f-460c-83d0-0581107395c9', '34723aff-0c9d-49d0-9896-7ab52df8cd8a')
  // Otherwise every press first brings the window to the front, whatever the user is doing.
  putAutoSetFocus(automation, 0)
  putConnectionTimeout(automation, 2000)
  putTransactionTimeout(automation, 4000)

  const visible = Buffer.alloc(24)
  visible.writeUInt16LE(11, 0)
  const onScreen = createPropertyCondition(automation, PROPERTY.isOffscreen, visible)
  const wanted = createAndCondition(automation, controlViewCondition(automation), onScreen)

  const request = createCacheRequest(automation)!
  for (const property of Object.values(PROPERTY)) addProperty(request, property)
  const SUBTREE = 7
  putTreeScope(request, SUBTREE)
  putTreeFilter(request, wanted)
  shared = { automation, request }
  return shared
}

const rectOf = (read: typeof cachedRectangle, element: Pointer): Rect => {
  const edges = new Int32Array(4)
  read(element, edges)
  const [left, top, right, bottom] = edges as unknown as [number, number, number, number]
  return { x: left, y: top, width: right - left, height: bottom - top }
}

const state = (element: Pointer, available: number, property: number): number | boolean | null =>
  cachedProperty(element, available) === true ? (cachedProperty(element, property) as number | boolean | null) : null

/** Icons are letters of the app's own font, which say nothing. */
const clean = (name: string) => name.replace(/\p{Private_Use}/gu, '').trim()

function describe(element: Pointer, id: number, parent: Control | null): Control {
  const role = ROLES[cachedProperty(element, PROPERTY.controlType) as number] ?? 'other'
  const is = (property: number) => cachedProperty(element, property) === true
  const checked = state(element, PROPERTY.isToggle, PROPERTY.toggleState)
  const expanded = state(element, PROPERTY.isExpandCollapse, PROPERTY.expandState)
  const LEAF = 3
  return {
    id,
    role,
    name: clean(cachedName(element, NAME_LIMIT)),
    value: null,
    help: cachedHelpText(element, NAME_LIMIT).trim(),
    key: cachedAutomationId(element, 60),
    parent: parent?.id ?? null,
    rect: rectOf(cachedRectangle, element),
    enabled: is(PROPERTY.isEnabled),
    focused: is(PROPERTY.hasKeyboardFocus),
    password: is(PROPERTY.isPassword),
    readOnly: state(element, PROPERTY.isValue, PROPERTY.isReadOnly) === true,
    dialog: is(PROPERTY.isDialog) || (parent?.dialog ?? false),
    checked: checked === null ? null : checked === 1,
    selected: state(element, PROPERTY.isSelectionItem, PROPERTY.isSelected) as boolean | null,
    expanded: expanded === null || expanded === LEAF ? null : expanded !== 0,
    pressable: is(PROPERTY.isInvoke) || checked !== null || is(PROPERTY.isSelectionItem) || expanded !== null,
    scrolls: is(PROPERTY.isScroll),
  }
}

const tidy = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\ufffc/g, '').trimEnd()

/** What can be seen of a long text, or null when the app does not tell. */
function visibleText(element: Pointer): string | null {
  const pattern = currentPattern(element, PATTERN.text)
  let ranges: Pointer | null = null
  try {
    ranges = pattern && visibleRanges(pattern)
    let shown = ''
    for (let i = 0; ranges && i < arrayLength(ranges) && shown.length < VALUE_LIMIT; i++) {
      const range = arrayElement(ranges, i)!
      shown += rangeText(range, VALUE_LIMIT, VALUE_LIMIT)
      free(range)
    }
    return tidy(shown) || null
  } catch {
    // Older text boxes offer this and then fail.
    return null
  } finally {
    free(ranges)
    free(pattern)
  }
}

/** The text in a field, or the address of a web page. Password fields are never asked, so nothing of them comes here. */
function valueOf(element: Pointer, role: string): string | null {
  if (currentIsPassword(element)) return null
  const value = currentProperty(element, VALUE, VALUE_LIMIT)
  if (role === 'document' && !/^[a-z][a-z+.-]+:/i.test(String(value))) {
    const visible = visibleText(element)
    if (visible) return visible
  }
  return typeof value === 'string' ? tidy(value) : value === null ? null : String(value)
}

let elements: Pointer[] = []

function forget(): void {
  elements.forEach(free)
  elements = []
}

/** Reads the visible controls of some windows, in the order of the screen reader. */
export function read(windows: Pointer[]): { controls: Control[]; cut: boolean } {
  const { automation, request } = start()
  forget()
  const controls: Control[] = []
  let cut = false

  const walk = (element: Pointer, parent: Control | null): void => {
    if (controls.length >= MAX_CONTROLS) {
      cut = true
      free(element)
      return
    }
    const control = describe(element, controls.length + 1, parent)
    controls.push(control)
    elements.push(element)
    const children = cachedChildren(element)
    if (!children) return
    const count = arrayLength(children)
    for (let i = 0; i < count; i++) {
      const child = arrayElement(children, i)
      if (child) walk(child, control)
    }
    free(children)
  }
  for (const window of windows) {
    const root = elementFromHandle(automation, window, request)
    if (root) walk(root, null)
  }

  const fields = controls.filter((control) => HAS_VALUE.has(control.role) && !isSecret(control, { controls }))
  // What has the focus matters most, then what can be typed into.
  fields.sort((a, b) => Number(b.focused) - Number(a.focused) || Number(a.readOnly) - Number(b.readOnly))
  for (const control of fields.slice(0, MAX_VALUES)) {
    try {
      control.value = valueOf(elements[control.id - 1]!, control.role)
    } catch {
      // It went away between the two reads.
    }
  }
  return { controls, cut }
}

const CHANGED = 'The window changed in the meantime.'

/** The element behind a number of the last look, if it is still what it was when the user or the rules allowed it. */
function elementAt(id: number, name: string): Pointer {
  const element = elements[id - 1]
  if (!element) throw new Error(CHANGED)
  let now: string
  try {
    now = clean(currentName(element, NAME_LIMIT))
  } catch {
    throw new Error(CHANGED)
  }
  if (now !== name) throw new Error(CHANGED)
  return element
}

function withPattern(element: Pointer, id: number, work: (pattern: Pointer) => void): boolean {
  const pattern = currentPattern(element, id)
  if (!pattern) return false
  try {
    work(pattern)
    return true
  } finally {
    free(pattern)
  }
}

/** Presses it in the way it offers. False when only the mouse can. */
export function press(id: number, name: string): boolean {
  const element = elementAt(id, name)
  return (
    withPattern(element, PATTERN.invoke, invoke) ||
    withPattern(element, PATTERN.toggle, toggle) ||
    withPattern(element, PATTERN.select, select) ||
    withPattern(element, PATTERN.expand, (pattern) =>
      currentProperty(element, PROPERTY.expandState) === 0 ? expand(pattern) : collapse(pattern),
    )
  )
}

export async function focus(id: number, name: string): Promise<void> {
  const element = elementAt(id, name)
  const hasFocus = () => currentProperty(element, PROPERTY.hasKeyboardFocus) === true
  if (hasFocus()) return
  // The older way only moves the focus. SetFocus also wrestles for the front, which can take two seconds.
  const TAKE_FOCUS = 1
  try {
    withPattern(element, PATTERN.legacy, (pattern) => selectAs(pattern, TAKE_FOCUS))
  } catch {
    // Not every app takes it.
  }
  // The app moves the focus a moment after it said yes.
  for (let waited = 0; waited < 250; waited += 25) {
    if (hasFocus()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  setFocus(element)
}

/** Puts text into a field in one go. False when the field does not take it this way. */
export function fill(id: number, name: string, value: string): boolean {
  const element = elementAt(id, name)
  if (currentIsPassword(element)) throw new Error('That is a password field.')
  if (currentProperty(element, PROPERTY.isReadOnly) !== false) return false
  return withPattern(element, PATTERN.value, (pattern) => withString(value, (string) => setValue(pattern, string)))
}

const LARGE = { up: 0, down: 3, none: 2 }
export function scrollBy(id: number, down: boolean): boolean {
  const element = elements[id - 1]
  if (!element) throw new Error(CHANGED)
  return withPattern(element, PATTERN.scroll, (pattern) => scroll(pattern, LARGE.none, down ? LARGE.down : LARGE.up))
}

/** Where it is now, scrolled into view first when it can be. */
export function place(id: number, name: string): Rect {
  const element = elementAt(id, name)
  withPattern(element, PATTERN.scrollItem, scrollIntoView)
  return rectOf(currentRectangle, element)
}
