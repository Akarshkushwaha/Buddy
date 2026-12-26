import { basename } from 'node:path'
import type { Project } from '@shared/types'
import { changed } from '../bus'
import { clearActivity, recordSample } from '../db/history'
import { listProjects } from '../db/projects'
import { getSettings } from '../db/settings'
import { every } from './every'

const EVERY = 5000
/** Longer gaps mean the computer slept or the user was away. */
const MAX_GAP = 15_000
const TELL_EVERY = 60_000
const KEEP = 30 * 86_400_000

const PRIVATE = /\b(incognito|inprivate|private browsing)\b/i
/** Letters and digits of any language, and what joins them into one name: "my-app" is not "app". */
const WORD = '[\\p{L}\\p{M}\\p{N}_-]'

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

/** The project whose folder or name stands in the window title as a whole word. The longest match wins. */
export function projectFor(title: string, projects: Pick<Project, 'id' | 'name' | 'repoPath'>[]): number | null {
  let best = { length: 0, id: null as number | null }
  for (const { id, name, repoPath } of projects) {
    for (const word of [name, repoPath ? basename(repoPath) : '']) {
      if (word.length <= best.length) continue
      const found = new RegExp(`(?<!${WORD})${escaped(word)}(?!${WORD})`, 'iu').test(title)
      if (found) best = { length: word.length, id }
    }
  }
  return best.id
}

export const isPrivate = (title: string): boolean => PRIVATE.test(title)

interface Tools {
  look: () => { title: string; app: string | null } | null
  present: () => boolean
}

export function startWatcher({ look, present }: Tools): void {
  let told = 0
  clearActivity(Date.now() - KEEP)
  every(EVERY, () => {
    try {
      const { onboarded, watchActivity, ignoredApps } = getSettings()
      if (!onboarded || !watchActivity || !present()) return
      const front = look()
      if (!front?.app || isPrivate(front.title)) return
      const app = front.app
      if (ignoredApps.some((ignored) => ignored.toLowerCase() === app.toLowerCase())) return
      const now = Date.now()
      recordSample({ app, title: front.title, projectId: projectFor(front.title, listProjects()) }, now, MAX_GAP)
      if (now - told < TELL_EVERY) return
      told = now
      changed('activity')
    } catch (error) {
      console.error('Recording activity failed:', error)
    }
  })
}
