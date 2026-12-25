import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, Notification } from 'electron'
import icon from '../../../resources/icon.png?asset'
import { testing } from './env'
import type { Notice } from './scheduler'
import { openTown } from './windows'

/** Windows drops the click of a notification whose object was garbage-collected, so the latest ones are kept. */
const recent: Notification[] = []

/** A Windows notification, for when Buddy cannot come and say it himself. */
export function notify({ title, body, open }: Notice): void {
  if (testing) {
    appendFileSync(join(app.getPath('userData'), 'notifications.log'), `${JSON.stringify({ title, body, open })}\n`)
    return
  }
  const notification = new Notification({ title, body, icon })
  notification.on('click', () => openTown(open))
  notification.on('failed', (_, error) => console.error('Windows did not show a notification:', error))
  notification.show()
  recent.push(notification)
  if (recent.length > 20) recent.shift()
}
