import { useId, useState } from 'react'
import { toDay } from '@shared/time'
import type { Settings } from '@shared/types'
import { call, useAction, useQuery } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button, Switch } from '../ui'
import { ConfirmDialog } from './ConfirmDialog'
import { saveSettings } from './save'
import { WordList } from './WordList'

export function PrivacyPage({ settings }: { settings: Settings }) {
  const seen = useQuery('activity.day', [toDay(Date.now())], ['activity']).data?.byApp.map(({ app }) => app)
  const ignoredId = useId()
  const [asking, setAsking] = useState(false)
  const [clear, clearing] = useAction(async () => {
    await call('activity.clear')
    toast('Activity history deleted')
  })
  return (
    <>
      <TrackingSwitch settings={settings} />
      <div className="py-2.5">
        <label htmlFor={ignoredId} className="font-semibold">
          Apps he never writes down
        </label>
        <p className="mt-0.5 mb-2 text-sm text-ink-2">Use the name you see under Your time.</p>
        <WordList
          id={ignoredId}
          words={settings.ignoredApps}
          suggestions={seen}
          placeholder="WhatsApp"
          onChange={(ignoredApps) => void saveSettings({ ignoredApps })}
        />
      </div>
      <div className="flex items-start justify-between gap-5 py-2.5">
        <div>
          <p className="font-semibold">Activity history</p>
          <p className="mt-0.5 text-sm text-ink-2">Everything recorded so far, on every day.</p>
        </div>
        <Button look="danger" busy={clearing} onClick={() => setAsking(true)}>
          Delete history
        </Button>
      </div>
      <ConfirmDialog
        title="Delete the activity history?"
        open={asking}
        onClose={() => setAsking(false)}
        action="Delete history"
        onConfirm={() => void clear()}
      >
        Your time becomes empty for every day so far. Your tasks, projects and notes stay as they are. This cannot be undone.
      </ConfirmDialog>
    </>
  )
}

const TrackingSwitch = ({ settings }: { settings: Settings }) => (
  <Switch
    label="Keep track of my time"
    hint="Records which app is in front, its window title, the project it belongs to and for how long. No keystrokes, no screenshots, no private browser windows. It is deleted after 30 days and stays on this computer, unless you ask Buddy about your time: then the AI is told the minutes per app and project."
    checked={settings.watchActivity}
    onChange={(watchActivity) => void saveSettings({ watchActivity })}
  />
)
