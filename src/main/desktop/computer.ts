import { spawn } from 'node:child_process'
import { existsSync, lstatSync } from 'node:fs'
import { delimiter, join, relative } from 'node:path'
import { shell } from 'electron'
import type { Computer, MediaKey } from '../computer'
import { listProjects } from '../db/projects'
import { closeMatches, type InstalledApp, listApps, matchApp } from './apps'
import { openWeb } from './web'
import { pressKey } from './win32'
import { openTown } from './windows'

const windows = process.env.SystemRoot ?? 'C:\\Windows'

const MEDIA: Record<MediaKey, number> = {
  mute: 0xad,
  volumeDown: 0xae,
  volumeUp: 0xaf,
  next: 0xb0,
  previous: 0xb1,
  playPause: 0xb3,
}
/** One press changes the volume by 2 %, which nobody would notice. */
const VOLUME_STEPS = 5

/** Starts a program that lives on after Buddy. No shell is involved, so nothing in the arguments can run. */
function launch(program: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

let installed: Promise<InstalledApp[]> | null = null

/** Reads the list again when asked to, and after a failure. */
function apps(again = false): Promise<InstalledApp[]> {
  if (!installed || again) {
    const reading = listApps()
    installed = reading
    reading.catch(() => {
      if (installed === reading) installed = null
    })
  }
  return installed
}

/** The spoken name only picks an entry from the list; it never becomes part of a command. */
async function openApp(name: string): Promise<string> {
  const known = installed !== null
  let app = matchApp(name, await apps())
  // It may have been installed since the list was read.
  if (!app && known) app = matchApp(name, await apps(true))
  if (!app) {
    const close = closeMatches(name, await apps())
    throw new Error(`No app called "${name}" is installed.${close.length > 0 ? ` Close: ${close.join(', ')}.` : ''}`)
  }
  if (app.shortcut) {
    const problem = await shell.openPath(app.shortcut)
    if (problem) throw new Error(`${app.name} did not open: ${problem}`)
  } else {
    await launch(join(windows, 'explorer.exe'), [`shell:AppsFolder\\${app.storeId}`])
  }
  return app.name
}

function findEditor(): string {
  const { LOCALAPPDATA = '', ProgramFiles = '', PATH = '' } = process.env
  const candidates = [
    join(LOCALAPPDATA, 'Programs/Microsoft VS Code/Code.exe'),
    join(ProgramFiles, 'Microsoft VS Code/Code.exe'),
    // The installer puts <VS Code>\bin on the PATH.
    ...PATH.split(delimiter)
      .filter((folder) => folder && existsSync(join(folder, 'code.cmd')))
      .map((folder) => join(folder, '../Code.exe')),
  ]
  const found = candidates.find((file) => existsSync(file))
  if (!found) throw new Error('VS Code was not found on this computer.')
  return found
}

async function openTerminal(folder: string): Promise<void> {
  const terminal = join(process.env.LOCALAPPDATA ?? '', 'Microsoft/WindowsApps/wt.exe')
  // This is an alias, not a real file, so existsSync cannot follow it.
  if (lstatSync(terminal, { throwIfNoEntry: false })) await launch(terminal, ['-d', '.'], folder)
  else await launch(join(windows, 'System32/cmd.exe'), ['/c', 'start', 'powershell.exe'], folder)
}

async function openProject(path: string, where: 'editor' | 'folder' | 'terminal'): Promise<void> {
  const folder = listProjects().find(({ repoPath }) => repoPath && relative(repoPath, path) === '')?.repoPath
  if (!folder) throw new Error('That folder does not belong to a project.')
  if (!existsSync(folder)) throw new Error(`The folder ${folder} no longer exists.`)
  if (where === 'editor') await launch(findEditor(), [folder])
  else if (where === 'terminal') await openTerminal(folder)
  else {
    const problem = await shell.openPath(folder)
    if (problem) throw new Error(problem)
  }
}

export const computer: Computer = {
  openApp,
  openWebsite: openWeb,
  openProject,
  showTown: (projectId) => openTown(projectId === null ? undefined : { view: 'projects', id: projectId }),
  media: (key) => pressKey(MEDIA[key], key.startsWith('volume') ? VOLUME_STEPS : 1),
}
