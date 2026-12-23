import { describe, expect, it, vi } from 'vitest'
import { extractAIText, hasAIProvider, runChatAI, WORKERS_AI_MODEL } from './ai-provider'

describe('provider IA Cantinero', () => {
  it('riconosce il binding Workers AI come provider senza secret', () => {
    expect(hasAIProvider({ AI: { run: vi.fn() } })).toBe(true)
    expect(hasAIProvider({})).toBe(false)
  })

  it('usa Workers AI con immagine data URL e thinking disabilitato', async () => {
    const run = vi.fn(async () => ({ choices: [{ message: { content: '{"name":"Campobrun"}' } }] }))
    const image = 'data:image/jpeg;base64,/9j/2Q=='
    const text = await runChatAI(
      { AI: { run } },
      [
        { role: 'system', content: 'Estrai JSON' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Leggi etichetta' },
            { type: 'image_url', image_url: { url: image } },
          ],
        },
      ],
      { temperature: 0, maxTokens: 700 },
    )

    expect(text).toBe('{"name":"Campobrun"}')
    expect(run).toHaveBeenCalledWith(
      WORKERS_AI_MODEL,
      expect.objectContaining({
        temperature: 0,
        max_completion_tokens: 700,
        chat_template_kwargs: { enable_thinking: false },
        messages: expect.arrayContaining([
          expect.objectContaining({
            content: expect.arrayContaining([
              { type: 'image_url', image_url: { url: image } },
            ]),
          }),
        ]),
      }),
    )
  })

  it('normalizza le risposte Workers AI e OpenAI-compatibili', () => {
    expect(extractAIText({ response: '  ok  ' })).toBe('ok')
    expect(extractAIText({ result: { response: 'ok' } })).toBe('ok')
    expect(extractAIText({ choices: [{ message: { content: [{ type: 'text', text: 'ok' }] } }] })).toBe('ok')
    expect(extractAIText({ choices: [] })).toBeUndefined()
  })
})
