import { call } from './api'
import { toast } from './toast'

/** Opens a web address in the user's own browser. Any other kind of link could start a program, so it does nothing. */
export function openLink(url: string): void {
  if (!/^(https?|mailto):/i.test(url)) return toast('That link does not lead to a web page.', { tone: 'error' })
  call('app.openExternal', url).catch((error: Error) => toast(error.message, { tone: 'error' }))
}
