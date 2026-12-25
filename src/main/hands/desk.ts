import { screen, type UtilityProcess, utilityProcess } from 'electron'
import type { Desk } from './types'
import helper from './win/helper?modulePath'

/** Reading a huge window takes a second. After this long the app in front hangs, and the helper with it. */
const PATIENCE = 12_000

interface Answer {
  id: number
  value?: unknown
  error?: string
}

let child: UtilityProcess | null = null
let last = 0
const waiting = new Map<number, (answer: Omit<Answer, 'id'>) => void>()

function start(): UtilityProcess {
  const started = utilityProcess.fork(helper, [String(process.pid)], { serviceName: 'Buddy hands' })
  started.on('message', ({ id, ...answer }: Answer) => waiting.get(id)?.(answer))
  started.on('exit', () => {
    if (child !== started) return
    child = null
    for (const answer of waiting.values()) answer({ error: 'My hands slipped. Ask me again.' })
  })
  return started
}

function ask<T>(call: keyof Desk, ...args: unknown[]): Promise<T> {
  child ??= start()
  const asked = child
  const id = ++last
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => asked.kill(), PATIENCE)
    waiting.set(id, ({ value, error }) => {
      clearTimeout(timer)
      waiting.delete(id)
      if (error === undefined) resolve(value as T)
      else reject(new Error(error))
    })
    asked.postMessage({ id, call, args })
  })
}

export const desk: Desk = {
  look: (withPicture) => ask('look', withPicture),
  front: () => ask('front'),
  act: (window, move) => ask('act', window, move),
  stop: () => ask('stop'),
  windows: () => ask('windows'),
  activate: (window) => ask('activate', window),
  touched: () => ask('touched'),
  clipboard: () => ask('clipboard'),
  resume: () => ask('resume'),
}

/** Windows counts real pixels, Buddy's own window counts CSS pixels. */
export const toCssPixels = (point: { x: number; y: number }): { x: number; y: number } => screen.screenToDipPoint(point)
