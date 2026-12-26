import { NobodyError } from '../ai/providers'
import { describeChange, isBare } from './describe'
import { readKeys, showKeys } from './keys'
import { isField, isTerminal, judge, offLimits, type Step, takesNewLines } from './rules'
import type { RawStep, Situation, Thought } from './think'
import type { Control, Desk, Look, Move, Rect, WindowInfo } from './types'

export interface HandsJob {
  /** What the user wants done, in their words plus whatever Buddy knows. */
  goal: string
  /** The app to do it in, when it is not the one in front. */
  app?: string
  /** The user's own words. A website they did not name is asked for. */
  said?: string
  /** Says what is happening now and where on the screen, in CSS pixels. */
  onStep: (step: string, at: { x: number; y: number } | null) => void
  /** Asks the user. Everything that sends, buys, deletes or cannot be undone must pass through here first. */
  confirm: (question: string) => Promise<boolean>
  signal: AbortSignal
}

export interface HandsTools {
  desk: Desk
  think: (situation: Situation) => Promise<Thought>
  /** Opens an app, or switches to its window, and returns its real name. */
  openApp: (name: string) => Promise<string>
  openWebsite: (url: string) => Promise<void>
  toCssPixels: (point: { x: number; y: number }) => { x: number; y: number }
}

const MAX_ROUNDS = 20
const MAX_STEPS = 5
/** Waiting for the user's answer does not count. */
const TIME_LIMIT = 150_000
const MAX_TEXT = 4000
/** Until the window shows what a press did. */
const SETTLE = 350

const TAKEN_OVER = 'You took over, so I stopped.'

/** Ends the job. The message is said to the user. */
class Stop extends Error {}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })

const middle = ({ x, y, width, height }: Rect) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) })
const short = (text: string, length = 60) => (text.length > length ? `${text.slice(0, length)}…` : text)
const hasFailed = (line: string) => line.startsWith('FAILED')
const called = (control: Control) => control.name || control.help || control.role

/** The same control in a newer look, where numbers may have moved. */
function findAgain(old: Control, { controls }: Look): Control | undefined {
  const same = controls.filter(({ role, name, key }) => role === old.role && name === old.name && key === old.key)
  const far = ({ rect }: Control) => Math.abs(rect.x - old.rect.x) + Math.abs(rect.y - old.rect.y)
  return same.sort((a, b) => far(a) - far(b))[0]
}

/** One of these may hold a whole drawing, so pressing it is not the same as clicking a spot in it. */
const AREAS = new Set(['image', 'document', 'pane', 'group', 'custom', 'other', 'window'])

/** Makes the AI's step precise, or says what is wrong with it. */
function readStep(raw: RawStep, look: Look): Step {
  const control = (): Control => {
    const found = look.controls.find(({ id }) => id === raw.id)
    if (!found) throw new Error(`There is no control number ${raw.id}.`)
    return found
  }
  const text = (raw.text ?? '').slice(0, MAX_TEXT)
  switch (raw.do) {
    case 'click':
      return { do: 'click', control: control() }
    case 'click_spot': {
      if (!look.picture) throw new Error('There is no picture yet. Ask for one first.')
      const { rect } = look.window
      const x = Math.round(rect.x + ((raw.x ?? 0) / 1000) * rect.width)
      const y = Math.round(rect.y + ((raw.y ?? 0) / 1000) * rect.height)
      const inside = (r: Rect) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
      const hit = look.controls
        .filter((other) => inside(other.rect) && !AREAS.has(other.role) && (other.pressable || isField(other)))
        .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0]
      return hit ? { do: 'click', control: hit } : { do: 'clickSpot', x, y, what: text }
    }
    case 'type': {
      if (!text) throw new Error('There is no text to type.')
      const target = raw.id === null ? look.controls.findLast(({ focused }) => focused) : control()
      if (!target) throw new Error('No field has the focus. Give the number of a field.')
      return { do: 'type', control: target, text, replace: raw.replace ?? false }
    }
    case 'keys': {
      const keys = readKeys(text)
      if (!keys) throw new Error(`"${text}" is not a key combination.`)
      return { do: 'keys', keys }
    }
    case 'scroll_down':
    case 'scroll_up':
      return { do: 'scroll', control: raw.id === null ? null : control(), down: raw.do === 'scroll_down' }
    case 'open_app':
      return { do: 'openApp', name: text }
    case 'open_website': {
      const url = URL.parse(/^https?:/i.test(text) ? text : `https://${text}`)
      if (!url || !/^https?:$/.test(url.protocol)) throw new Error('That is not a web address.')
      return { do: 'openWebsite', url }
    }
    case 'wait':
    case 'picture':
      return { do: 'wait' }
  }
}

function describeStep(step: Step): string {
  switch (step.do) {
    case 'click':
      return `clicked "${short(called(step.control))}"`
    case 'clickSpot':
      return `clicked on ${short(step.what)}`
    case 'type':
      return `typed "${short(step.text, 200)}" into "${short(called(step.control))}"`
    case 'keys':
      return `pressed ${showKeys(step.keys)}`
    case 'scroll':
      return `scrolled ${step.down ? 'down' : 'up'}`
    case 'openApp':
      return `opened ${step.name}`
    case 'openWebsite':
      return `opened ${step.url.host}`
    case 'wait':
      return 'waited a moment'
  }
}

/** See, do a little, look again, until it is done. */
export async function run(job: HandsJob, { desk, think, openApp, openWebsite, toCssPixels }: HandsTools): Promise<string> {
  /** Ends when the user says stop, or shows it by using the computer. */
  const taken = new AbortController()
  const signal = AbortSignal.any([job.signal, taken.signal])
  const said = job.said ?? job.goal
  const typed: string[] = []
  const past: string[] = []
  /** Questions the user said yes to. Nothing is sent, bought or deleted twice because the AI missed that it worked. */
  const agreed = new Set<string>()
  /** Who got a message, and the button that sent it. One request is one message to each. */
  const sent = new Set<string>()
  let deadline = Date.now() + TIME_LIMIT
  let watcher = { on: false }
  let label = 'Having a look'
  let withPicture = false
  /** The clipboard after Buddy copied something. Another number means that the user copied since. */
  let ownCopy: number | null = null
  let before: Look | null = null

  const race = <T>(work: Promise<T>): Promise<T> => {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
    })
  }

  /** A hand on the mouse pauses him; a key, a click or another window stops him. */
  async function yieldToUser(window?: string): Promise<void> {
    const how = await desk.touched()
    if (how === 'no') return
    const QUIET = 1200
    const PATIENCE = 12_000
    for (let waited = 0; how === 'mouse' && waited < PATIENCE; waited += QUIET) {
      await desk.resume()
      await pause(QUIET, job.signal)
      const again = await desk.touched()
      if (again === 'mouse') continue
      if (again === 'keys' || (window && (await desk.front())?.handle !== window)) break
      return
    }
    throw new Stop(TAKEN_OVER)
  }

  /** A key stops even a request to the AI that is under way. The mouse is looked at between steps. */
  async function watch(): Promise<void> {
    watcher.on = false
    const mine = { on: true }
    watcher = mine
    while (mine.on) {
      if ((await desk.touched()) === 'keys' && mine.on) taken.abort(new Stop(TAKEN_OVER))
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
  }
  // When the helper is gone, the next step says so.
  const startWatching = () => void watch().catch(() => {})

  async function see(withPicture = false): Promise<Look> {
    // While Windows changes from one window to the next, none is in front.
    for (let tries = 0; tries < 6; tries++) {
      const look = await race(desk.look(withPicture))
      if (look) {
        const reason = offLimits(look)
        if (reason) throw new Stop(reason)
        return look
      }
      await pause(500, signal)
    }
    throw new Stop('I cannot see a window to work in. Bring the app to the front and ask me again.')
  }

  async function thinkAgain(look: Look): Promise<Thought> {
    const situation = { goal: job.goal, look, past, signal }
    try {
      return await race(think(situation))
    } catch (error) {
      signal.throwIfAborted()
      const LONGEST_WAIT = 25
      const seconds = error instanceof NobodyError ? error.retryAfter : null
      if (seconds === null || seconds > LONGEST_WAIT) throw error
      job.onStep('Catching my breath', null)
      deadline += seconds * 1000
      await pause(seconds * 1000 + 300, signal)
      return race(think(situation))
    }
  }

  const show = (step: string, rect: Rect | null) => job.onStep(step, rect && toCssPixels(middle(rect)))

  /** Types with the keyboard. A new line is Shift+Enter where Enter would send. */
  async function typeKeys(window: string, control: Control, look: Look, text: string, replace: boolean): Promise<void> {
    const act = (move: Move) => race(desk.act(window, move))
    await act({ kind: 'focus', id: control.id, name: control.name })
    await act({ kind: 'keys', keys: replace ? ['ctrl', 'a'] : ['ctrl', 'end'] })
    const newLine = takesNewLines(control, look) ? ['enter'] : ['shift', 'enter']
    for (const [i, line] of text.replace(/\r\n?/g, '\n').split('\n').entries()) {
      if (i > 0) await act({ kind: 'keys', keys: newLine })
      if (line) await act({ kind: 'type', text: line })
    }
  }

  /** Waits for another window or page to come to the front, but not forever: it may have been there already. */
  async function arrive(window: WindowInfo): Promise<void> {
    for (let waited = 0; waited < 5000; waited += 300) {
      await pause(300, signal)
      const now = await desk.front()
      if (now && (now.handle !== window.handle || now.title !== window.title)) return pause(700, signal)
    }
  }

  async function execute(step: Step, look: Look): Promise<void> {
    const window = look.window.handle
    const act = (move: Move) => race(desk.act(window, move))
    switch (step.do) {
      case 'click': {
        const { id, name } = step.control
        const onlyFocus = isField(step.control) && step.control.role !== 'combobox'
        return act({ kind: onlyFocus ? 'focus' : 'press', id, name })
      }
      case 'clickSpot':
        return act({ kind: 'click', x: step.x, y: step.y })
      case 'type': {
        const { control, text, replace } = step
        typed.push(text)
        // The user agreed to run it, so Enter belongs to it.
        if (isTerminal(look, control)) {
          await act({ kind: 'type', text })
          return act({ kind: 'keys', keys: ['enter'] })
        }
        if (replace || !control.value) {
          const filled = act({ kind: 'setText', id: control.id, name: control.name, text }).then(
            () => true,
            () => false,
          )
          if (await filled) {
            const after = await see()
            const field = findAgain(control, after)
            if (!field) throw new Error('The field went away.')
            const start = (words: string) => words.replace(/\s+/g, ' ').trim().slice(0, 100)
            if (start(field.value ?? '') === start(text)) return act({ kind: 'focus', id: field.id, name: field.name })
            return typeKeys(window, field, after, text, true)
          }
        }
        return typeKeys(window, control, look, text, replace)
      }
      case 'keys': {
        const before = await desk.clipboard()
        await act({ kind: 'keys', keys: step.keys })
        if (!['ctrl+c', 'ctrl+x'].includes(step.keys.join('+'))) return
        await pause(SETTLE, signal)
        const now = await desk.clipboard()
        if (now !== before) ownCopy = now
        return
      }
      case 'scroll': {
        const inside = step.control ?? look.controls.find(({ scrolls }) => scrolls)
        return act({ kind: 'scroll', id: inside?.scrolls ? inside.id : null, down: step.down })
      }
      case 'openApp':
        await race(openApp(step.name))
        return arrive(look.window)
      case 'openWebsite':
        await race(openWebsite(step.url.href))
        return arrive(look.window)
      case 'wait':
        return pause(1200, signal)
    }
  }

  /** The step for the window as it is now, or null when what it needs is gone. */
  const inNow = (step: Step, look: Look): Step | null => {
    if (!('control' in step) || !step.control) return step
    const control = findAgain(step.control, look)
    return control ? ({ ...step, control } as Step) : null
  }

  /** Asks the rules, and the user when they say so. Returns the window it may be done in. */
  async function permitted(step: Step, look: Look): Promise<{ step: Step; look: Look; asked: boolean }> {
    const copied = async () => ownCopy !== null && (await desk.clipboard()) === ownCopy
    const verdict = judge({ step, look, said, typed, copied: await copied() })
    if (verdict.may === 'go') return { step, look, asked: false }
    if (verdict.may === 'never') throw new Error(verdict.why)
    const same = verdict.question.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
    const sends = verdict.question.startsWith('Send "')
    // The end of the question says who gets it. A press that sends nothing readable goes by its button.
    const target = sends ? verdict.question.slice(verdict.question.indexOf('" ') + 1) : step.do === 'click' ? step.control.name : ''
    if (agreed.has(same) || sent.has(target)) throw new Error('You did exactly this already and the user agreed to it once. If nothing else is left, say finished.')
    const since = Date.now()
    watcher.on = false
    const yes = await race(job.confirm(verdict.question))
    deadline += Date.now() - since
    if (!yes) throw new Stop(`I left that, because I did not get your yes: ${verdict.question}`)
    // The answer may have taken the focus, and the window may have changed since. Only what was asked is done.
    await race(desk.activate(look.window.handle))
    await pause(SETTLE, signal)
    await desk.resume()
    startWatching()
    const fresh = await see()
    const again = inNow(step, fresh)
    const verdictNow = again && judge({ step: again, look: fresh, said, typed, copied: await copied() })
    if (!again || fresh.window.handle !== look.window.handle || verdictNow?.may !== 'ask' || verdictNow.question !== verdict.question) {
      throw new Error('The window changed while the user was asked.')
    }
    agreed.add(same)
    if (sends) sent.add(target).add(step.do === 'click' ? step.control.name : target)
    return { step: again, look: fresh, asked: true }
  }

  /** Does the steps of one thought. What goes wrong is written down for the next. */
  async function perform(steps: RawStep[], first: Look): Promise<void> {
    for (const raw of steps.slice(0, MAX_STEPS)) {
      if (raw.do === 'picture') return
      let done = `${raw.do} ${raw.text ?? raw.id ?? ''}`
      try {
        await yieldToUser(first.window.handle)
        // Thinking and the step before took time, so the rules must see the window as it is now.
        const look = await see()
        const step = inNow(readStep(raw, first), look)
        if (!step || look.window.handle !== first.window.handle) {
          past.push(`NOT DONE: ${done}. The window had changed.`)
          return
        }
        done = describeStep(step)
        const allowed = await permitted(step, look)
        if ('control' in allowed.step && allowed.step.control) show(label, allowed.step.control.rect)
        await execute(allowed.step, allowed.look)
        past.push(allowed.asked ? `${done}, the user had said yes, and it is DONE` : done)
        await pause(SETTLE, signal)
        // What the user was asked about changes things, so the steps after it may no longer fit.
        if (allowed.asked) return
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof Stop) throw error
        past.push(`FAILED: ${done}. ${(error as Error).message}`)
        return
      }
    }
  }

  await desk.resume()
  startWatching()
  try {
    show(label, null)
    if (job.app) {
      const start = await desk.front()
      job.onStep(`Going to ${job.app}`, null)
      past.push(`opened ${await race(openApp(job.app))}`)
      if (start) await arrive(start)
    }
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      if (Date.now() > deadline) break
      await yieldToUser()
      let look = await see(withPicture)
      if (!look.picture && isBare(look)) look = await see(true)
      if (before && past.length > 0) past.push(`${past.pop()} -> ${describeChange(before, look)}`)
      before = look
      const thought = await thinkAgain(look)
      withPicture = thought.steps.some((step) => step.do === 'picture') || past.slice(-2).filter(hasFailed).length === 2
      if (thought.stuck) throw new Stop(thought.stuck)
      if (thought.steps.length === 0) {
        if (thought.finished) return thought.finished
        past.push('You gave no step. Give one, or say finished or stuck.')
        continue
      }
      label = thought.now.trim() || label
      show(label, null)
      await perform(thought.steps, look)
    }
    const last = past.findLast((line) => !hasFailed(line))
    throw new Stop(`That took too long, so I stopped.${last ? ` The last thing I did: ${last}.` : ''}`)
  } catch (error) {
    job.signal.throwIfAborted()
    throw taken.signal.aborted ? taken.signal.reason : error
  } finally {
    watcher.on = false
    if (signal.aborted) await desk.stop()
  }
}
