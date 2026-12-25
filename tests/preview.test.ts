import { expect, test, vi } from 'vitest'
import { handle, start } from './preview/server'

// The preview and the lab run the data layer in plain Node. One import of Electron on the way there breaks both.
vi.mock('electron', () => {
  throw new Error('Something the preview needs imports electron.')
})

test('the preview answers calls without Electron', async () => {
  start(() => {})
  expect(await handle('settings.get', [])).toMatchObject({ ok: true })
  await import('../src/main/hands/rules')
})
