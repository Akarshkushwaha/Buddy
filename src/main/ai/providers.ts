import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { z } from 'zod'
import { duration } from '@shared/time'
import type { ProviderId } from '@shared/types'
import { getKey, getSettings } from '../db/settings'

export interface Model {
  provider: ProviderId
  name: string
}

/** Fast, and with its own limits on Groq: used for dictation, and when the large model has run out. */
export const GROQ_SMALL = 'openai/gpt-oss-20b'

const NAME: Record<ProviderId, string> = { sarvam: 'Sarvam', groq: 'Groq', gemini: 'Gemini', anthropic: 'Anthropic' }
const BASE_URL: Record<ProviderId, string> = {
  sarvam: 'https://api.sarvam.ai/v2',
  groq: 'https://api.groq.com/openai/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  anthropic: 'https://api.anthropic.com',
}
/** Claude thinks before it answers; the others are quick or stuck. */
const TIMEOUT: Record<ProviderId, number> = { sarvam: 40_000, groq: 25_000, gemini: 25_000, anthropic: 90_000 }

// ── What can go wrong ────────────────────────────────────────────────────

type Problem = 'key' | 'limit' | 'size' | 'offline' | 'busy' | 'model' | 'answer' | 'declined' | 'other'

/** Why one provider could not answer, in words the user can act on. */
export class AiError extends Error {
  readonly provider: ProviderId
  readonly problem: Problem
  /** Seconds until the limit allows another request, when the provider says so. */
  readonly retryAfter: number | null

  constructor(provider: ProviderId, problem: Problem, message: string, retryAfter: number | null = null) {
    super(message)
    this.provider = provider
    this.problem = problem
    this.retryAfter = retryAfter
  }
}

const wait = (seconds: number) =>
  seconds < 90 ? `${Math.max(1, Math.ceil(seconds))} seconds` : duration(Math.ceil(seconds / 60))

/** Turns an SDK error into an AiError. Anything that is not the provider's doing is thrown on. */
export function explain(error: unknown, { provider, name }: Model): AiError {
  if (error instanceof AiError) return error
  const who = NAME[provider]
  if (error instanceof OpenAI.APIConnectionTimeoutError || error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiError(provider, 'busy', `${who} took too long to answer.`)
  }
  if (error instanceof OpenAI.APIConnectionError || error instanceof Anthropic.APIConnectionError) {
    return new AiError(provider, 'offline', `Could not reach ${who}. Check your internet connection.`)
  }
  if (!(error instanceof OpenAI.APIError || error instanceof Anthropic.APIError)) throw error

  const { status = 0, message } = error
  // Gemini answers a wrong key with 400 instead of 401.
  if (status === 401 || status === 403 || (status === 400 && /api key not valid/i.test(message))) {
    return new AiError(provider, 'key', `${who} did not accept the key. Check it in Settings.`)
  }
  if (status === 402) return new AiError(provider, 'limit', `${who} has no credits left. Add some on its website.`)
  if (status === 429) {
    const seconds = Number(error.headers?.get('retry-after'))
    const again = `Try again in ${seconds ? wait(seconds) : 'a minute'}.`
    return new AiError(provider, 'limit', `${who} has reached its limit. ${again}`, seconds || null)
  }
  if (status === 413) return new AiError(provider, 'size', `That is too much text for ${who} at once.`)
  if (status >= 500 || status === 408) return new AiError(provider, 'busy', `${who} is not available right now.`)
  if (status === 404) return new AiError(provider, 'model', `${who} has no model called ${name}. Choose another in Settings.`)
  // The model wrote a tool call or JSON that Groq could not use.
  const code = 'code' in error ? error.code : null
  if (code === 'tool_use_failed' || code === 'json_validate_failed') return unusable(provider)
  return new AiError(provider, 'other', `${who} refused the request: ${message.replace(/^\d+ /, '').slice(0, 200)}`)
}

export const unusable = (provider: ProviderId) =>
  new AiError(provider, 'answer', `${NAME[provider]} gave an answer Buddy could not use. Try again.`)

const declined = (provider: ProviderId) =>
  new AiError(provider, 'declined', `${NAME[provider]} declined to answer that. Try wording it differently.`)

/** Nobody could answer. When only limits are in the way, `retryAfter` says how many seconds until one of them ends. */
export class NobodyError extends Error {
  readonly retryAfter: number | null

  constructor(message: string, failures: AiError[]) {
    super(message)
    const waits = failures.flatMap(({ retryAfter }) => (retryAfter === null ? [] : [retryAfter]))
    this.retryAfter = waits.length > 0 ? Math.min(...waits) : null
  }
}

/** One message for the user when nobody could answer. */
function nobody(failures: AiError[]): Error {
  if (failures.length === 0) return new Error('Add an AI key in Settings first, from Sarvam or, for free, from Groq.')
  if (failures.every((failure) => failure.problem === 'offline')) {
    return new Error('No AI can be reached. Check your internet connection.')
  }
  // Two Groq models can fail in one go; the last one says when Groq is back.
  const perProvider = new Map(failures.map((failure) => [failure.provider, failure.message]))
  return new NobodyError([...perProvider.values()].join(' '), failures)
}

// ── Who answers ──────────────────────────────────────────────────────────

/** Every provider with a key, the preferred one first. */
export function availableProviders(): ProviderId[] {
  const { provider } = getSettings()
  const order: ProviderId[] = ['sarvam', 'groq', 'gemini', 'anthropic']
  if (provider !== 'auto') order.sort((a, b) => Number(b === provider) - Number(a === provider))
  return order.filter((id) => getKey(id) !== null)
}

function modelsToTry({ first, large }: Choice): Model[] {
  const { models, provider: chosen } = getSettings()
  const providers = availableProviders()
  if (first && chosen === 'auto') providers.sort((a, b) => Number(b === first) - Number(a === first))
  return providers.flatMap((provider) => {
    const names = provider === 'groq' && !large ? new Set([models.groq, GROQ_SMALL]) : [models[provider]]
    return [...names].map((name) => ({ provider, name }))
  })
}

interface Choice {
  /** Who is best at this. The user's own choice in Settings comes before it. */
  first?: ProviderId
  /** Leaves out Groq's small model, for work where a mistake costs more than a wait. */
  large?: boolean
  signal?: AbortSignal
}

/** Does the work with the first model that can, moving on to the next when one fails. */
export async function withFirstAble<T>(work: (model: Model) => Promise<T>, choice: Choice = {}): Promise<T> {
  const failures: AiError[] = []
  for (const model of modelsToTry(choice)) {
    const last = failures.at(-1)
    // Groq's second model shares the key, the connection and the size limit of the first.
    if (last?.provider === model.provider && last.problem !== 'limit' && last.problem !== 'answer') continue
    try {
      return await work(model)
    } catch (error) {
      choice.signal?.throwIfAborted()
      const failure = explain(error, model)
      console.warn(`[ai] ${model.provider} ${model.name}: ${failure.message}`)
      // Another provider is not a way around a refusal.
      if (failure.problem === 'declined') throw failure
      failures.push(failure)
    }
  }
  throw nobody(failures)
}

// ── Talking to a model ───────────────────────────────────────────────────

type JsonSchema = { type: 'object'; [key: string]: unknown }

export interface ToolSpec {
  name: string
  description: string
  input: JsonSchema
}

export interface ToolCall {
  id: string
  name: string
  input: unknown
}

export interface ToolResult {
  id: string
  output: string
  failed: boolean
}

interface Message {
  role: 'user' | 'assistant'
  text: string
  /** A JPEG in base64. The models of Sarvam and Groq cannot see, so they get only the text. */
  picture?: string
}

interface Request {
  system: string
  messages: Message[]
  tools?: ToolSpec[]
  /** The answer must be JSON of this shape. */
  json?: JsonSchema
  effort: 'low' | 'medium'
  timeout?: number
  signal?: AbortSignal
}

/** Sends the results of the tools that were asked for last, and returns what the model says next. */
type Conversation = (results?: ToolResult[]) => Promise<{ text: string; calls: ToolCall[] }>

export function converse(model: Model, request: Request): Conversation {
  return model.provider === 'anthropic' ? withClaude(model, request) : withOpenAiStyle(model, request)
}

type OpenAiStyle = Exclude<ProviderId, 'anthropic'>

export function openAiClient(provider: OpenAiStyle, timeout = TIMEOUT[provider]): OpenAI {
  const apiKey = getKey(provider) ?? ''
  return new OpenAI({
    apiKey,
    baseURL: BASE_URL[provider],
    // No retries: the next provider is faster than waiting for this one.
    maxRetries: 0,
    timeout,
    // Sarvam's own header works for everything it offers, a bearer token only for some.
    ...(provider === 'sarvam' && { defaultHeaders: { Authorization: null, 'api-subscription-key': apiKey } }),
  })
}

const FORMAT = 'Answer with JSON alone, matching this JSON Schema:'
/** Sarvam thinks for 10 to 20 seconds before such an answer. */
const FORMAT_TIMEOUT = 60_000

function withOpenAiStyle({ provider, name }: Model, request: Request): Conversation {
  // Held to a format, Sarvam does not think first: measured, it then gave empty lists and wrong dates. Asked for it, it is right.
  const asked = provider === 'sarvam' && request.json
  const client = openAiClient(provider as OpenAiStyle, asked ? FORMAT_TIMEOUT : request.timeout)
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: 'system', content: asked ? `${request.system}\n\n${FORMAT}\n${JSON.stringify(request.json)}` : request.system },
    ...request.messages.map(({ role, text, picture }): OpenAI.ChatCompletionMessageParam =>
      role === 'user' && picture && provider === 'gemini'
        ? {
            role,
            content: [
              { type: 'text', text },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${picture}` } },
            ],
          }
        : { role, content: text },
    ),
  ]
  const tools = request.tools?.map(({ name, description, input }) => ({
    type: 'function' as const,
    function: { name, description, parameters: input },
  }))
  return async (results = []) => {
    messages.push(...results.map(({ id, output }) => ({ role: 'tool' as const, tool_call_id: id, content: output })))
    const body: OpenAI.ChatCompletionCreateParamsNonStreaming = {
      model: name,
      messages,
      ...(tools && { tools }),
      ...(request.json && !asked && {
        response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: request.json } },
      }),
      ...((provider === 'sarvam' || name.startsWith('openai/gpt-oss')) && { reasoning_effort: request.effort }),
      // Sarvam has no limit of its own. Its thinking counts towards this.
      ...(provider === 'sarvam' && { max_tokens: 16_384 }),
    }
    const { choices } = await client.chat.completions.create(body, { signal: request.signal })
    const choice = choices?.[0]
    if (choice?.finish_reason === 'content_filter') throw declined(provider)
    if (!choice || choice.finish_reason === 'length') throw unusable(provider)
    // It goes back exactly as it came: Gemini keeps its thought signatures in the tool calls.
    // Sarvam gets it without the thinking, which is long and not needed again.
    const { role, content, tool_calls } = choice.message
    messages.push(provider === 'sarvam' ? { role, content, ...(tool_calls?.length && { tool_calls }) } : choice.message)
    const calls = (choice.message.tool_calls ?? []).flatMap((call) =>
      call.type === 'function' ? [{ id: call.id, name: call.function.name, input: readJson(plainMarks(call.function.arguments) || '{}') }] : [],
    )
    return { text: plainMarks(choice.message.content ?? ''), calls }
  }
}

function withClaude({ provider, name }: Model, request: Request): Conversation {
  const client = new Anthropic({
    apiKey: getKey(provider),
    baseURL: BASE_URL[provider],
    maxRetries: 0,
    timeout: request.timeout ?? TIMEOUT[provider],
  })
  const messages: Anthropic.Beta.BetaMessageParam[] = request.messages.map(({ role, text, picture }) => ({
    role,
    content: picture
      ? [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: picture } },
          { type: 'text', text },
        ]
      : text,
  }))
  const tools = request.tools?.map(({ name, description, input }) => ({ name, description, input_schema: input }))
  return async (results = []) => {
    if (results.length > 0) {
      messages.push({
        role: 'user',
        content: results.map(({ id, output, failed }) => ({
          type: 'tool_result' as const,
          tool_use_id: id,
          content: output,
          is_error: failed,
        })),
      })
    }
    const body: Anthropic.Beta.MessageCreateParamsNonStreaming = {
      model: name,
      // Thinking counts towards this, so it leaves plenty of room above the answer itself.
      max_tokens: 16_000,
      system: request.system,
      messages,
      ...(tools && { tools }),
      output_config: {
        effort: request.effort,
        ...(request.json && { format: { type: 'json_schema' as const, schema: request.json } }),
      },
      // A request stopped by mistake is answered by an earlier Claude model instead of failing.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    }
    const response = await client.beta.messages.create(body, { signal: request.signal })
    if (response.stop_reason === 'refusal') throw declined(provider)
    // Cut off, or never in the shape asked for: a tool call in it may be incomplete.
    if (!['end_turn', 'stop_sequence', 'tool_use'].includes(response.stop_reason ?? '')) throw unusable(provider)
    // The history only ever grows; Claude rejects thinking blocks whose past was edited.
    messages.push({ role: 'assistant', content: response.content })
    const texts = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : []))
    const calls = response.content.flatMap((block) =>
      block.type === 'tool_use' ? [{ id: block.id, name: block.name, input: block.input }] : [],
    )
    return { text: request.json ? (texts.at(-1) ?? '') : texts.join(''), calls }
  }
}

/** gpt-oss writes special hyphens and spaces, and a search for "follow-up" would not find those. */
const plainMarks = (text: string) => text.replace(/[\u2010\u2011]/g, '-').replace(/[\u00a0\u202f]/g, ' ')

function readJson(text: string): unknown {
  try {
    // Models that are only asked for JSON like to put it in a code block.
    return JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ''))
  } catch {
    // The shape check that follows reports it.
    return undefined
  }
}

/** Not every provider knows these. Zod still checks them. */
const BOUNDS = new Set(['$schema', 'minimum', 'maximum', 'exclusiveMinimum', 'minLength', 'minItems'])

/** The JSON Schema of a Zod object in the plain form all providers accept: null as a second type, no bounds. */
export function jsonSchema(shape: z.ZodType): JsonSchema {
  const plain = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(plain)
    if (node === null || typeof node !== 'object') return node
    const { anyOf, ...rest } = node as Record<string, unknown>
    const kept = Object.entries(rest).filter(([key]) => !BOUNDS.has(key))
    const entries = Object.fromEntries(kept.map(([key, value]) => [key, plain(value)]))
    if (!Array.isArray(anyOf)) return entries
    const [first, second] = anyOf.map(plain) as Record<string, unknown>[]
    const simple = anyOf.length === 2 && second?.type === 'null' && typeof first?.type === 'string' && !first.enum
    return simple ? { ...first, ...entries, type: [first.type, 'null'] } : { ...entries, anyOf: anyOf.map(plain) }
  }
  return plain(z.toJSONSchema(shape)) as JsonSchema
}

type Question = Omit<Request, 'tools' | 'json'> & Omit<Choice, 'signal'>

/** Asks for an answer in a fixed shape. */
export function askFor<T>(shape: z.ZodType<T>, { first, large, ...request }: Question): Promise<T> {
  const json = jsonSchema(shape)
  return withFirstAble(
    async (model) => {
      const { text } = await converse(model, { ...request, json })()
      const answer = shape.safeParse(readJson(text))
      if (!answer.success) throw unusable(model.provider)
      return answer.data
    },
    { first, large, signal: request.signal },
  )
}
