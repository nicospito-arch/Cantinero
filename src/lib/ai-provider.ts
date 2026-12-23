/**
 * Provider IA del Worker Cantinero.
 *
 * Ordine di scelta:
 * 1. provider esterno OpenAI-compatibile (`AI_API_KEY`);
 * 2. Meta Model API (`MODEL_API_KEY`);
 * 3. Workers AI tramite binding `AI`, senza chiave da trasferire o custodire.
 *
 * Il binding Workers AI è il percorso predefinito in produzione: il Worker è
 * già autenticato verso Cloudflare e non serve alcun secret aggiuntivo.
 */

export type AIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface AIMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | AIContentPart[]
}

export interface WorkersAIBinding {
  run: (model: string, inputs: Record<string, unknown>) => Promise<unknown>
}

export interface AIEnv {
  AI?: WorkersAIBinding
  AI_API_KEY?: string
  AI_BASE_URL?: string
  AI_MODEL?: string
  MODEL_API_KEY?: string
}

export interface ChatAIOptions {
  temperature: number
  maxTokens: number
}

export const WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it'

export function hasAIProvider(env: AIEnv): boolean {
  return Boolean(env.AI_API_KEY || env.MODEL_API_KEY || env.AI)
}

function textFromContent(content: unknown): string | undefined {
  if (typeof content === 'string') return content.trim() || undefined
  if (!Array.isArray(content)) return undefined
  const text = content
    .map((part) => {
      if (!part || typeof part !== 'object') return ''
      const value = (part as { text?: unknown }).text
      return typeof value === 'string' ? value : ''
    })
    .join('')
    .trim()
  return text || undefined
}

/** Normalizza le forme di risposta OpenAI-compatibili e Workers AI. */
export function extractAIText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (!value || typeof value !== 'object') return undefined

  const record = value as Record<string, unknown>
  const direct = textFromContent(record.response) ?? textFromContent(record.content)
  if (direct) return direct

  if (Array.isArray(record.choices)) {
    for (const choice of record.choices) {
      if (!choice || typeof choice !== 'object') continue
      const message = (choice as Record<string, unknown>).message
      if (message && typeof message === 'object') {
        const text = textFromContent((message as Record<string, unknown>).content)
        if (text) return text
      }
      const text = textFromContent((choice as Record<string, unknown>).text)
      if (text) return text
    }
  }

  if (record.result && typeof record.result === 'object') {
    return extractAIText(record.result)
  }
  return undefined
}

async function runExternalProvider(
  provider: { key: string; base: string; model: string },
  messages: AIMessage[],
  options: ChatAIOptions,
): Promise<string> {
  const res = await fetch(`${provider.base}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: provider.model,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      messages,
    }),
  })
  if (!res.ok) throw new Error(`Provider IA: HTTP ${res.status}`)
  const text = extractAIText(await res.json())
  if (!text) throw new Error('Risposta IA vuota')
  return text
}

async function runWorkersAI(
  binding: WorkersAIBinding,
  messages: AIMessage[],
  options: ChatAIOptions,
): Promise<string> {
  const result = await binding.run(WORKERS_AI_MODEL, {
    messages,
    temperature: options.temperature,
    max_completion_tokens: options.maxTokens,
    // Per JSON e schede brevi il ragionamento esplicito consuma solo token
    // e può sporcare il formato atteso dai parser.
    chat_template_kwargs: { enable_thinking: false },
  })
  const text = extractAIText(result)
  if (!text) throw new Error('Risposta IA vuota')
  return text
}

export async function runChatAI(
  env: AIEnv,
  messages: AIMessage[],
  options: ChatAIOptions,
): Promise<string> {
  if (env.AI_API_KEY) {
    return runExternalProvider(
      {
        key: env.AI_API_KEY,
        base: (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
        model: env.AI_MODEL || 'gpt-4o-mini',
      },
      messages,
      options,
    )
  }
  if (env.MODEL_API_KEY) {
    return runExternalProvider(
      { key: env.MODEL_API_KEY, base: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' },
      messages,
      options,
    )
  }
  if (env.AI) return runWorkersAI(env.AI, messages, options)
  throw new Error('IA non configurata')
}
