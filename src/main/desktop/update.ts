import type { UpdateStatus } from '@shared/types'

const FIRST_LOOK = 60_000
const LOOK_EVERY = 6 * 60 * 60_000

/** What is used of electron-updater, so that tests can stand in for it. */
export interface Updater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates: () => Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>
  downloadUpdate: () => Promise<unknown>
  quitAndInstall: (silent: boolean, runAfter: boolean) => void
  on: (event: 'download-progress', listener: (progress: { percent: number }) => void) => unknown
}

export interface UpdateTools {
  version: string
  /** Null when this is not the installed app, which has nothing to update. */
  updater: Updater | null
  /** Windows have to read the status again. */
  changed: () => void
  /** Called once for each new version. */
  found: (version: string) => void
  every: (ms: number, work: () => void) => void
}

/** GitHub needs a few minutes to list a new release, so only a failed connection is blamed on the internet. */
const whyNot = (error: Error) =>
  /net::ERR_|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/.test(error.message)
    ? 'I could not look for a new version. Check your internet connection.'
    : 'GitHub could not tell me the newest version. Try again in a few minutes.'

/** Looks for a new version now and then. Nothing is downloaded or installed before the user says so. */
export function createUpdates({ version, updater, changed, found, every }: UpdateTools) {
  let status: UpdateStatus = { version, state: updater ? 'unknown' : 'off', next: null, percent: 0, problem: null }

  const show = (patch: Partial<UpdateStatus>) => {
    status = { ...status, ...patch }
    changed()
  }
  const busy = () => status.state === 'looking' || status.state === 'loading' || status.state === 'installing'

  /** `asked` is false when he looks by himself. Then being offline is nothing to tell anyone about. */
  async function look(asked: boolean): Promise<void> {
    if (!updater || busy()) return
    const before = status
    show({ state: 'looking', problem: null })
    try {
      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable) return show({ state: 'latest', next: null })
      const next = result.updateInfo.version
      show({ state: 'found', next })
      if (!asked) found(next)
    } catch (error) {
      console.warn('[update] could not look for a new version:', (error as Error).message)
      show(asked ? { state: before.next ? 'found' : 'unknown', problem: whyNot(error as Error) } : before)
    }
  }

  async function install(): Promise<void> {
    if (!updater || status.state !== 'found') return
    show({ state: 'loading', percent: 0, problem: null })
    try {
      await updater.downloadUpdate()
      show({ state: 'installing', percent: 100 })
      updater.quitAndInstall(true, true)
    } catch (error) {
      console.error('[update] could not install the new version:', error)
      show({ state: 'found', problem: 'The new version could not be downloaded. Try again in a while.' })
    }
  }

  if (updater) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.on('download-progress', ({ percent }) => {
      const rounded = Math.floor(percent)
      if (status.state === 'loading' && rounded !== status.percent) show({ percent: rounded })
    })
    setTimeout(() => void look(false), FIRST_LOOK).unref()
    every(LOOK_EVERY, () => void look(false))
  }
  return { status: () => status, look: () => look(true), install }
}
