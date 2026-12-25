import type { Desk } from '../types'
import { realFingers } from './fingers'
import { createDesk } from './serve'

// Started by desk.ts as a process of its own. It answers one request at a time.

const desk = createDesk(Number(process.argv.at(-1)), realFingers)

process.parentPort.on('message', async ({ data }) => {
  const { id, call, args } = data as { id: number; call: keyof Desk; args: never[] }
  try {
    const value = await (desk[call] as (...given: never[]) => Promise<unknown>)(...args)
    process.parentPort.postMessage({ id, value })
  } catch (error) {
    process.parentPort.postMessage({ id, error: (error as Error).message })
  }
})
