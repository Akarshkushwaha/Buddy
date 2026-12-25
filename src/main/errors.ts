import { appendFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog } from 'electron'
import { testing } from './desktop/env'

/** An error that comes back with every frame must not fill the disk. */
const MOST = 50

let running = false
let quitting = false
let count = 0

/** From now on an error is written down and Buddy carries on. Before that he cannot work, so the user is told. */
export function started(): void {
  running = true
}

/** Without this, Electron shows a box with a stack trace, and shows it again for every error. */
export function failed(error: unknown): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error)
  if (testing) {
    // On a developer's screen a test may show nothing at all, so it ends here, where the test notices it.
    writeSync(2, `Error in the main process: ${text}\n`)
    app.exit(1)
  } else if (running || quitting) {
    console.error('Error in the main process:', error)
    if (count++ < MOST) appendFileSync(join(app.getPath('userData'), 'errors.log'), `${new Date().toLocaleString()} ${text}\n`)
  } else {
    dialog.showErrorBox('Buddy could not start', error instanceof Error ? error.message : text)
    app.exit(1)
  }
}

app.on('before-quit', () => {
  quitting = true
})
process.on('uncaughtException', failed)
process.on('unhandledRejection', failed)
