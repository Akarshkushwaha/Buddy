import { createStore } from '../../lib/store'

export type SettingsPage = 'talk' | 'apps' | 'ai' | 'shortcuts' | 'you' | 'memory' | 'log' | 'privacy' | 'computer'

/** Which page of Settings is open, or null for the list of them. */
export const settingsPage = createStore<SettingsPage | null>(null)
