import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createEars, RATE } from './ears'
import type { FromWorker, Heard, ToWorker } from './engine'
import { fullSpeed } from './fullSpeed'
import { createMouth } from './mouth'
import { createSenses } from './senses'
import { toWav } from '@shared/wav'

const send = (message: FromWorker) => process.parentPort.postMessage(message)
const heard = (what: Heard) => send({ heard: what })

let ears: ReturnType<typeof createEars> | undefined
let mouth: ReturnType<typeof createMouth> | undefined
/** The voice makes one sentence at a time. */
let speaking: Promise<unknown> = Promise.resolve()

function start(models: string): void {
  try {
    fullSpeed()
  } catch (error) {
    console.error('The voice may be slow:', error)
  }
  ears = createEars(createSenses(join(models, 'ears')), (what) => {
    if (what.kind !== 'sound') return heard(what)
    heard({ kind: 'words', wav: toWav(what.samples, RATE), seconds: what.samples.length / RATE })
  })
  const voice = join(models, 'voice')
  // The library ends the whole process when a file is missing.
  if (!existsSync(join(voice, 'voice.bin'))) return
  mouth = createMouth(voice)
  // The first sentence is slow while the model settles in, so nobody has to hear that one.
  speaking = mouth.then((say) => say('Hello.')).catch((error: unknown) => console.error('No voice:', error))
}

async function speak(id: number, text: string): Promise<void> {
  const wav = await mouth
    ?.then((say) => say(text))
    .catch((error: unknown) => {
      console.error('This could not be said:', error)
      return null
    })
  send({ spoken: id, wav: wav ?? null })
}

process.parentPort.on('message', ({ data }: { data: ToWorker }) => {
  switch (data.do) {
    case 'start':
      return start(data.models)
    case 'hear':
      return ears?.hear(data.samples)
    case 'awaitName':
      return ears?.awaitName(data.on)
    case 'listen':
      return ears?.listen(data.how)
    case 'finish':
      return ears?.finish()
    case 'forget':
      return ears?.forget()
    case 'speak':
      speaking = speaking.then(() => speak(data.id, data.text))
  }
})
