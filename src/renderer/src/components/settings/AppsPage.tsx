import type { Settings } from '@shared/types'
import { Switch } from '../ui'
import { saveSettings } from './save'

export const AppsPage = ({ settings }: { settings: Settings }) => (
  <>
    <ScreenSwitch settings={settings} />
    <p className="mt-4 text-ink-2">Ask him to fill in a form, write a reply or find a setting, and he goes there and does it while you watch.</p>
    <ul className="mt-4 border-t border-line">
      <li className="border-b border-line py-2.5">He looks only when you ask for something, never in between.</li>
      <li className="border-b border-line py-2.5">Before he sends, buys or deletes anything, he asks you first.</li>
      <li className="border-b border-line py-2.5">Say “stop”, click him or press Esc, and he lets go at once.</li>
    </ul>
    <p className="mt-4 text-ink-2">
      Keep passwords and private chats out of the window you ask him to use. Without this, he can still open apps, folders and
      websites for you.
    </p>
  </>
)

export const ScreenSwitch = ({ settings }: { settings: Settings }) => (
  <Switch
    label="Let him use my apps"
    hint="He may look at the window in front and click and type in it. What that window shows is sent to the AI provider. With a free Gemini key, Google may use it to improve its products."
    checked={settings.useScreen}
    onChange={(useScreen) => void saveSettings({ useScreen })}
  />
)
