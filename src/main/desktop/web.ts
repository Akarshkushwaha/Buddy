import { shell } from 'electron'
import { testing } from './env'

/** Opens an address in the default browser. Anything but http(s) could start a program, so it is refused. */
export async function openWeb(address: string): Promise<void> {
  const url = URL.parse(address)
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') throw new Error('Only web addresses can be opened.')
  if (!testing) await shell.openExternal(url.href)
}
