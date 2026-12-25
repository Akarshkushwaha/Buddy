export type MediaKey = 'playPause' | 'next' | 'previous' | 'volumeUp' | 'volumeDown' | 'mute'

/** What the assistant may do outside Buddy. Everything here only opens or plays; nothing sends, changes or deletes. */
export interface Computer {
  /** Opens an installed app and returns its real name. Throws, naming close matches, when none fits. */
  openApp: (name: string) => Promise<string>
  /** Opens an http(s) address in the default browser. */
  openWebsite: (url: string) => Promise<void>
  openProject: (path: string, where: 'editor' | 'folder' | 'terminal') => Promise<void>
  media: (key: MediaKey) => void
  /** Opens the town, at a project's building when one is given. */
  showTown: (projectId: number | null) => void
}

let computer: Computer | null = null

/** Set by the desktop app. In tests and the browser preview there is no computer to act on. */
export function useComputer(next: Computer): void {
  computer = next
}

export const getComputer = (): Computer | null => computer
