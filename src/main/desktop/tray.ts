import { app, Menu, Tray } from 'electron'
import icon from '../../../resources/icon.ico?asset'
import { onChanged } from '../bus'
import { getSettings, saveSettings } from '../db/settings'
import { todayView } from '../today'
import { every } from './every'

interface Actions {
  talk: () => void
  type: () => void
  dictate: () => void
  open: () => void
  showOrHide: () => void
  /** A version that is ready to be installed. */
  newVersion: () => string | null
  update: () => void
}

/** Windows cuts longer tooltips off anyway. */
const TOOLTIP = 120

export function startTray(actions: Actions): void {
  const tray = new Tray(icon)
  tray.on('click', actions.open)

  const showMenu = () => {
    const { watchActivity } = getSettings()
    const next = actions.newVersion()
    tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(next ? [{ label: `Update to version ${next}`, click: actions.update }, { type: 'separator' as const }] : []),
        { label: 'Talk to Buddy', click: actions.talk },
        { label: 'Type to him', click: actions.type },
        { label: 'Dictate', click: actions.dictate },
        { label: 'Open the town', click: actions.open },
        { label: 'Show or hide him', click: actions.showOrHide },
        { type: 'separator' },
        {
          label: 'Pause activity tracking',
          type: 'checkbox',
          checked: !watchActivity,
          click: () => saveSettings({ watchActivity: !watchActivity }),
        },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ]),
    )
  }
  const showTask = () => {
    const { current, tasks } = todayView()
    const title = current && tasks[current.taskId]?.title
    tray.setToolTip((title ? `Now: ${title}` : 'Buddy').slice(0, TOOLTIP))
  }

  showMenu()
  showTask()
  onChanged((topics) => {
    if (topics.includes('settings') || topics.includes('update')) showMenu()
    if (topics.some((topic) => topic === 'tasks' || topic === 'plan')) showTask()
  })
  // The plan moves on by itself as time passes.
  every(60_000, showTask)
}
