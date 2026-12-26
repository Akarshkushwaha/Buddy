import type { UpdateStatus } from '@shared/types'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createUpdates, type Updater } from '../src/main/desktop/update'

const MINUTE = 60_000

function setUp({ available = true, version = '1.3.0' } = {}) {
  const log: string[] = []
  const shown: UpdateStatus['state'][] = []
  let progress = (_: { percent: number }) => {}
  const updater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: available, updateInfo: { version } })),
    downloadUpdate: vi.fn(async () => progress({ percent: 41.7 })),
    quitAndInstall: vi.fn(),
    on: (_, listener) => void (progress = listener),
  } satisfies Updater
  const updates = createUpdates({
    version: '1.2.0',
    updater,
    changed: () => shown.push(updates.status().state),
    found: (next) => void log.push(next),
    every: (ms, work) => void setInterval(work, ms),
  })
  return { updates, updater, log, shown }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('he looks by himself and tells, but downloads and installs nothing without a yes', async () => {
  const { updates, updater, log } = setUp()
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(log).toEqual(['1.3.0'])
  expect(updates.status()).toMatchObject({ version: '1.2.0', state: 'found', next: '1.3.0' })
  await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE)
  expect(updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false })
  expect(updater.downloadUpdate).not.toHaveBeenCalled()
  expect(updater.quitAndInstall).not.toHaveBeenCalled()
})

test('one click downloads the version and restarts as it, also when clicked twice', async () => {
  const { updates, updater, shown } = setUp()
  await updates.look()
  await Promise.all([updates.install(), updates.install()])
  expect(shown).toEqual(['looking', 'found', 'loading', 'loading', 'installing'])
  expect(updater.downloadUpdate).toHaveBeenCalledTimes(1)
  expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
})

test('a failed download can be tried again', async () => {
  const { updates, updater } = setUp()
  await updates.look()
  updater.downloadUpdate.mockRejectedValueOnce(new Error('sha512 checksum mismatch'))
  await updates.install()
  expect(updates.status()).toMatchObject({ state: 'found', problem: expect.stringContaining('could not be downloaded') })
  expect(updater.quitAndInstall).not.toHaveBeenCalled()
  await updates.install()
  expect(updater.quitAndInstall).toHaveBeenCalled()
})

test('being offline is only told to someone who asked', async () => {
  const { updates, updater } = setUp()
  updater.checkForUpdates.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'))
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(updates.status()).toMatchObject({ state: 'unknown', problem: null })
  await updates.look()
  expect(updates.status().problem).toContain('internet connection')
})

test('an answer from GitHub that is no use is not blamed on the internet', async () => {
  const { updates, updater } = setUp()
  updater.checkForUpdates.mockRejectedValue(new Error('No published versions on GitHub'))
  await updates.look()
  expect(updates.status().problem).toContain('Try again in a few minutes')
  expect(updates.status().problem).not.toContain('internet')
})

test('the newest version has nothing to install', async () => {
  const { updates, updater, log } = setUp({ available: false, version: '1.2.0' })
  await updates.look()
  await updates.install()
  expect(updates.status()).toMatchObject({ state: 'latest', next: null })
  expect(updater.downloadUpdate).not.toHaveBeenCalled()
  expect(log).toEqual([])
})

test('an app that was not installed does nothing', async () => {
  const updates = createUpdates({ version: '1.2.0', updater: null, changed: () => {}, found: () => {}, every: () => {} })
  await updates.look()
  await updates.install()
  expect(updates.status().state).toBe('off')
})
