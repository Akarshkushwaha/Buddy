import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { promisify } from 'node:util'

export interface InstalledApp {
  name: string
  /** A Start menu shortcut, or the ID of a Store app. */
  shortcut?: string
  storeId?: string
}

export const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')

const wordsOf = (name: string) => name.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** "vscode" stands for Visual Studio Code: the start of each word in turn. */
function abbreviates(short: string, words: string[]): boolean {
  if (!short) return true
  const [word, ...others] = words
  if (!word) return false
  for (let n = Math.min(word.length, short.length); n > 0; n--) {
    if (short.startsWith(word.slice(0, n)) && abbreviates(short.slice(n), others)) return true
  }
  return false
}

/** Each test is looser than the one before; the first that any app passes decides. */
const TESTS: ((app: string[], wanted: string[]) => boolean)[] = [
  (app, wanted) => app.join('') === wanted.join(''),
  // Nobody says the version: "Visual Studio 2022".
  (app, wanted) => app.filter((word) => !/^\d+$/.test(word)).join('') === wanted.join(''),
  (app, wanted) => app.join('').startsWith(wanted.join('')),
  (app, wanted) => wanted.every((word) => app.some((other) => other.startsWith(word))),
  (app, wanted) => abbreviates(wanted.join(''), app),
]

/** The app meant by a spoken or typed name. Among equals the shortest name is the app itself, not one of its tools. */
export function matchApp(name: string, apps: InstalledApp[]): InstalledApp | null {
  const wanted = wordsOf(name)
  if (wanted.length === 0) return null
  const byLength = [...apps].sort((a, b) => a.name.length - b.name.length)
  for (const test of TESTS) {
    const found = byLength.find((app) => test(wordsOf(app.name), wanted))
    if (found) return found
  }
  return null
}

/** Names to suggest when nothing matches: those with a word that starts the same. */
export function closeMatches(name: string, apps: InstalledApp[]): string[] {
  const starts = wordsOf(name).filter((word) => word.length >= 3).map((word) => word.slice(0, 3))
  const close = apps.filter((app) => wordsOf(app.name).some((word) => starts.some((start) => word.startsWith(start))))
  return [...new Set(close.map((app) => app.name))].slice(0, 5)
}

const isApp = ({ name }: InstalledApp) => !/uninstall/i.test(name)

async function shortcuts(): Promise<InstalledApp[]> {
  const roots = [process.env.APPDATA, process.env.ProgramData].flatMap((root) =>
    root ? join(root, 'Microsoft/Windows/Start Menu/Programs') : [],
  )
  const lists = await Promise.all(roots.map((root) => readdir(root, { recursive: true, withFileTypes: true })))
  return lists
    .flat()
    .filter((entry) => /\.lnk$/i.test(entry.name))
    .map((entry) => ({ name: parse(entry.name).name, shortcut: join(entry.parentPath, entry.name) }))
}

async function storeApps(): Promise<InstalledApp[]> {
  const command =
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ConvertTo-Json -Compress -InputObject @(Get-StartApps)'
  const { stdout } = await promisify(execFile)(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  const apps = JSON.parse(stdout) as { Name: string; AppID: string }[]
  // Only Store apps have a "!" in their ID. The others are the shortcuts above.
  return apps.filter((app) => app.AppID.includes('!')).map((app) => ({ name: app.Name, storeId: app.AppID }))
}

export async function listApps(): Promise<InstalledApp[]> {
  return (await Promise.all([shortcuts(), storeApps()])).flat().filter(isApp)
}
