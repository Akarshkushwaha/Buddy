import type { AiStatus, ProviderId } from '@shared/types'
import { getKey, getSettings, saveSettings, setKey } from '../db/settings'
import { availableProviders, converse, explain } from './providers'

export { capture, undoCapture } from './capture'
export { sendChat } from './chat'
export { chooseDay, draftTasks, type DayAnswer, type DayQuestion } from './plan'
export { takeDown, transcribe } from './speech'
export { say } from './sarvam'

export function aiStatus(): AiStatus {
  const { models } = getSettings()
  const status = (provider: ProviderId) => ({ hasKey: getKey(provider) !== null, model: models[provider] })
  return {
    providers: { sarvam: status('sarvam'), groq: status('groq'), gemini: status('gemini'), anthropic: status('anthropic') },
    active: availableProviders()[0] ?? null,
    speech: getKey('sarvam') !== null || getKey('groq') !== null,
  }
}

/** With a first key from Sarvam he also takes its voice and listens for any language. Both can be changed in Settings. */
export function saveKey(provider: ProviderId, key: string): void {
  const first = provider === 'sarvam' && key.trim() !== '' && getKey('sarvam') === null
  setKey(provider, key)
  if (first) saveSettings({ voice: 'sarvam', speechLanguage: null })
}

/** Makes one tiny request; throws with a readable reason when it fails. */
export async function testProvider(provider: ProviderId): Promise<void> {
  if (!getKey(provider)) throw new Error('Save a key first.')
  const model = { provider, name: getSettings().models[provider] }
  try {
    await converse(model, { system: 'Answer in one word.', messages: [{ role: 'user', text: 'Say OK.' }], effort: 'low' })()
  } catch (error) {
    throw explain(error, model)
  }
}
