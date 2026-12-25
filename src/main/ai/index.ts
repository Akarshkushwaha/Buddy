import type { AiStatus, ProviderId } from '@shared/types'
import { getKey, getSettings } from '../db/settings'
import { availableProviders, converse, explain } from './providers'

export { capture, undoCapture } from './capture'
export { sendChat } from './chat'
export { chooseDay, draftTasks, type DayAnswer, type DayQuestion } from './plan'
export { cleanUp, transcribe } from './speech'

export function aiStatus(): AiStatus {
  const { models } = getSettings()
  const status = (provider: ProviderId) => ({ hasKey: getKey(provider) !== null, model: models[provider] })
  return {
    providers: { groq: status('groq'), gemini: status('gemini'), anthropic: status('anthropic') },
    active: availableProviders()[0] ?? null,
    speech: getKey('groq') !== null,
  }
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
