import { getComputer } from '../computer'
import { getSettings } from '../db/settings'
import { matchApp } from '../desktop/apps'
import { type HandsJob, type HandsTools, run } from './run'
import { think } from './think'

export type { HandsJob } from './run'

/** For when `useScreen` is off. Buddy says it, and Settings may show it. */
export const ASK_FOR_SCREEN =
  'I need your okay first. Turn on "Let him use my apps" in Settings. I then see the window in front, and what it shows goes to the AI provider. With a free Gemini key, Google may use it to improve its products.'

async function windowsTools(): Promise<HandsTools> {
  if (process.env.BUDDY_TEST === '1') throw new Error('Buddy cannot use other apps in a test.')
  // Only the desktop app has Electron, so tests and the preview never load this.
  const { desk, toCssPixels } = await import('./desk')
  const computer = getComputer()
  if (!computer) throw new Error('Buddy cannot use apps here.')
  return {
    desk,
    toCssPixels,
    think,
    openWebsite: computer.openWebsite,
    openApp: async (name) => {
      const open = (await desk.windows()).flatMap(({ app, handle }) => (app ? [{ name: app, handle }] : []))
      const found = matchApp(name, open)
      if (!found) return computer.openApp(name)
      await desk.activate(open.find((window) => window === found)!.handle)
      return found.name
    },
  }
}

/** Uses the app in front for the user, one step at a time. Resolves with what was done; rejects with why it could not. */
export async function useHands(job: HandsJob): Promise<string> {
  if (!getSettings().useScreen) throw new Error(ASK_FOR_SCREEN)
  return run(job, await windowsTools())
}
