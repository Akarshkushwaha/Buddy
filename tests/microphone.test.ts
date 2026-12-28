import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const calls: [string, unknown][] = []
vi.mock('../src/renderer/src/lib/api', () => ({ call: async (name: string, value: unknown) => void calls.push([name, value]) }))
vi.mock('../src/renderer/src/voice/hear.worklet.js?url&no-inline', () => ({ default: '' }))

import { createMicrophone } from '../src/renderer/src/voice/microphone'

/** Every microphone that was opened. */
let opened: { ended: () => void; sound: () => void; stopped: boolean }[]
let refuse: string | null
let device: string
let deviceChanged: (() => void) | null

beforeEach(() => {
  vi.useFakeTimers()
  calls.length = 0
  opened = []
  refuse = deviceChanged = null
  device = 'laptop'
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => {
        if (refuse) throw Object.assign(new Error(refuse), { name: refuse })
        const mic = { ended: () => {}, sound: () => {}, stopped: false }
        opened.push(mic)
        const track = { stop: () => (mic.stopped = true), addEventListener: (_: string, ended: () => void) => (mic.ended = ended) }
        return { getTracks: () => [track] }
      },
      enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'default', groupId: device }],
      addEventListener: (_: string, changed: () => void) => (deviceChanged = changed),
      removeEventListener: () => (deviceChanged = null),
    },
  })
  vi.stubGlobal('AudioContext', class {
    audioWorklet = { addModule: async () => {} }
    createMediaStreamSource = () => ({ connect: () => {} })
    close = async () => {}
  })
  vi.stubGlobal('AudioWorkletNode', class {
    port = {
      set onmessage(hear: (message: { data: Float32Array }) => void) {
        opened.at(-1)!.sound = () => hear({ data: new Float32Array(1) })
      },
    }
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const heard = () => calls.filter(([name]) => name === 'voice.hear').length
/** The newest microphone works for so many seconds. */
async function works(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    opened.at(-1)!.sound()
    await wait(1000)
  }
}

async function start() {
  const microphone = createMicrophone()
  microphone.open()
  await wait(0)
  return microphone
}

test('one that works is left alone', async () => {
  await start()
  await works(60)
  deviceChanged!()
  await wait(0)
  expect(opened).toHaveLength(1)
  expect(heard()).toBe(60)
})

test('one that was unplugged is opened again until it works', async () => {
  await start()
  refuse = 'NotFoundError'
  opened[0]!.ended()
  await wait(11_000)
  expect(calls.map(([, message]) => message)).toEqual(['The microphone is gone.', "I can't find a microphone.", "I can't find a microphone."])
  refuse = null
  await wait(5000)
  expect(opened).toHaveLength(2)
  await works(10)
  expect(heard()).toBe(10)
})

test('one that fell silent, as after sleep, is opened again', async () => {
  await start()
  await works(3)
  await wait(6000)
  expect(opened).toHaveLength(2)
  expect(opened[0]!.stopped).toBe(true)
  opened[0]!.sound()
  expect(heard()).toBe(3)
})

test('he follows the user to another microphone', async () => {
  await start()
  device = 'headset'
  deviceChanged!()
  await wait(0)
  expect(opened.map(({ stopped }) => stopped)).toEqual([true, false])
})

test('a closed one stays closed', async () => {
  const microphone = await start()
  microphone.close()
  await wait(60_000)
  expect(opened).toHaveLength(1)
  expect(opened[0]!.stopped).toBe(true)
  expect(deviceChanged).toBeNull()
  expect(calls).toEqual([])
})
