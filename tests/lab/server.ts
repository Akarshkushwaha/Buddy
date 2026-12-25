import { createServer } from 'node:net'
import { createInterface } from 'node:readline'
import type { Desk } from '../../src/main/hands/types'
import { createDesk } from '../../src/main/hands/win/serve'
import { labFingers, pretend } from './fingers'

// Runs on the hidden desktop and does what the helper process does in the app, one line of JSON per request.

const desk = createDesk(process.pid, labFingers)

createServer((socket) => {
  createInterface({ input: socket }).on('line', async (line) => {
    const { id, call, args } = JSON.parse(line) as { id: number; call: keyof Desk | 'pretend'; args: unknown[] }
    try {
      const value =
        call === 'pretend'
          ? pretend[args[0] as keyof typeof pretend]()
          : await (desk[call] as (...given: unknown[]) => Promise<unknown>)(...args)
      socket.write(`${JSON.stringify({ id, value })}\n`)
    } catch (error) {
      socket.write(`${JSON.stringify({ id, error: (error as Error).message, stack: (error as Error).stack })}\n`)
    }
  })
}).listen(process.argv[2])
