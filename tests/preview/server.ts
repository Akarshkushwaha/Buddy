import type { Events } from '@shared/api'
import type { BuddyState } from '@shared/types'
import { onChanged } from '../../src/main/bus'
import { openDb } from '../../src/main/db'
import { useCipher } from '../../src/main/db/settings'
import { answer, dataHandlers, type DesktopCall, type Handlers } from '../../src/main/handlers'
import { seed } from './seed'

type Send = <E extends keyof Events>(event: E, payload: Events[E]) => void
let send: Send = () => {}

const quiet: BuddyState = { activity: 'idle', heard: null, says: null, step: null, actions: [], at: null, turn: 0 }

/** Harmless stand-ins for what only Electron can do. */
const desktop: Handlers<DesktopCall> = {
  'buddy.state': () => quiet,
  'buddy.listen': () => {},
  'buddy.tell': () => {},
  'buddy.answer': () => {},
  'buddy.stop': () => {},
  'buddy.touchable': () => {},
  'buddy.carry': () => {},
  'buddy.drop': () => {},
  'buddy.type': () => {},
  'buddy.say': () => {},
  'speech.speak': () => null,
  'buddy.menu': () => {},
  'buddy.pose': () => ({ visible: true, gait: 'stand', still: true, facing: 0, carried: false, side: 'left', grow: 'up' }),
  'buddy.bubble': () => {},
  'voice.hear': () => {},
  'voice.micFailed': () => {},
  'voice.played': () => {},
  'town.open': (to) => {
    if (to) send('navigate', to)
  },
  'dictation.toggle': () => {},
  'projects.openFolder': () => {},
  'update.status': () => ({ version: '1.2.0', state: 'found', next: '1.3.0', percent: 0, problem: null }),
  'update.look': () => {},
  'update.install': () => {},
  'app.hotkeys': () => [
    { id: 'dictate', accelerator: 'Ctrl+Alt+D', registered: true },
    { id: 'talk', accelerator: 'Ctrl+Alt+J', registered: true },
    { id: 'capture', accelerator: 'Ctrl+Alt+Q', registered: false },
    { id: 'open', accelerator: 'Ctrl+Alt+R', registered: true },
  ],
  'app.recordingKeys': () => {},
  'app.pickFolder': () => 'C:\\Code',
  'app.openExternal': () => {},
  'app.windowButtons': () => {},
}

export function start(sender: Send): void {
  send = sender
  useCipher({ encrypt: String, decrypt: String })
  openDb(':memory:')
  onChanged((topics) => send('changed', topics))
  void seed()
}

export const handle = (name: string, args: unknown[]) => answer({ ...dataHandlers, ...desktop }, name, args)
