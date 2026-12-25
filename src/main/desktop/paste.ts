import { setTimeout as wait } from 'node:timers/promises'
import { clipboard, ClipboardItem } from 'electron'
import { testing } from './env'
import { sendPaste } from './win32'

const KEPT = ['text/plain', 'text/html', 'text/rtf', 'image/png', 'text/uri-list']
/** Apps read the clipboard only when they get to the key press. */
const RESTORE_AFTER = 600

/** Copies what is on the clipboard now; reading later would already find our own text. */
async function remember(): Promise<Record<string, Blob>> {
  const [item] = await clipboard.read()
  const kept: Record<string, Blob> = {}
  for (const type of item?.types ?? []) {
    if (!KEPT.includes(type)) continue
    const blob = (await item!.getType(type)) as Blob
    kept[type] = new Blob([await blob.arrayBuffer()], { type })
  }
  return kept
}

async function restore(kept: Record<string, Blob>, ours: string): Promise<void> {
  await wait(RESTORE_AFTER)
  // Something newer was copied in the meantime.
  if ((await clipboard.readText()) !== ours) return
  if (Object.keys(kept).length > 0) await clipboard.write([new ClipboardItem(kept)])
  else clipboard.clear()
}

export async function copyText(text: string): Promise<void> {
  if (!testing) await clipboard.writeText(text)
}

/** Types text into the app in front through the clipboard, then puts the clipboard back. */
export async function pasteText(text: string): Promise<void> {
  if (testing) return
  const kept = await remember()
  await clipboard.writeText(text)
  sendPaste()
  restore(kept, text).catch((error: unknown) => console.error('The clipboard could not be put back:', error))
}
