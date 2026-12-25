import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Desk } from '../../src/main/hands/types'
import { startHidden, stopHidden } from './desktop'

const PREFIX = 'buddy-lab-'
// A killed run cannot remove its own folder.
for (const old of readdirSync(tmpdir()).filter((name) => name.startsWith(PREFIX))) {
  try {
    rmSync(join(tmpdir(), old), { recursive: true, force: true })
  } catch {
    // Another run is using it.
  }
}
export const temp = mkdtempSync(join(tmpdir(), PREFIX))

export const open = startHidden

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
export const openEdge = (url: string): void =>
  open(EDGE, [
    `--user-data-dir=${join(temp, 'edge')}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--mute-audio',
    '--disable-features=msEdgeSidebarV2', '--window-size=1200,900', url,
  ])

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Starts the server on the hidden desktop and speaks with it. */
export async function openLab(serverFile: string): Promise<Desk & { pretend: (what: 'mouse' | 'key') => Promise<void> }> {
  const pipe = `\\\\.\\pipe\\buddy-lab-${process.pid}`
  open(process.execPath, [serverFile, pipe])
  let socket: Socket | null = null
  for (let tries = 0; !socket && tries < 40; tries++) {
    await pause(150)
    socket = await new Promise<Socket | null>((resolve) => {
      const trying = connect(pipe, () => resolve(trying)).once('error', () => resolve(null))
    })
  }
  if (!socket) throw new Error('The lab did not start.')
  const waiting = new Map<number, (answer: { value?: unknown; error?: string }) => void>()
  createInterface({ input: socket }).on('line', (line) => {
    const answer = JSON.parse(line) as { id: number; value?: unknown; error?: string }
    waiting.get(answer.id)?.(answer)
    waiting.delete(answer.id)
  })
  let last = 0
  const ask = (call: string, ...args: unknown[]) =>
    new Promise<never>((resolve, reject) => {
      const id = ++last
      waiting.set(id, ({ value, error }) => (error === undefined ? resolve(value as never) : reject(new Error(error))))
      socket.write(`${JSON.stringify({ id, call, args })}\n`)
    })
  return {
    look: (withPicture) => ask('look', withPicture),
    front: () => ask('front'),
    act: (window, move) => ask('act', window, move),
    stop: () => ask('stop'),
    windows: () => ask('windows'),
    activate: (window) => ask('activate', window),
    touched: () => ask('touched'),
    clipboard: () => ask('clipboard'),
    resume: () => ask('resume'),
    pretend: (what) => ask('pretend', what),
  }
}

export async function closeLab(): Promise<void> {
  stopHidden()
  await pause(500)
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {
    // The browser is still letting go of its files. The next run removes them.
  }
}
