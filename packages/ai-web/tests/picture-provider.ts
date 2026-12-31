// SPDX-License-Identifier: Apache-2.0
// A fake picture provider in the shape of each API's documented answers
// (docs/spec/generated-pictures.md, Providers).
export const PICTURE_KEY = 'sk-fake-picture-key'
/** the first bytes of a PNG are enough: nothing here draws it */
export const PNG = btoa('\x89PNG\r\n\x1a\nrest')

export const PROVIDERS = {
  openai: { provider: 'openai', model: 'chat' },
  gemini: { provider: 'gemini', model: 'chat' },
  openrouter: { provider: 'custom', model: 'chat', baseUrl: 'https://openrouter.ai/api/v1' },
} as const
export type Name = keyof typeof PROVIDERS

export const configurationOf = (name: Name) => ({
  ...PROVIDERS[name],
  apiKey: PICTURE_KEY,
  remember: false,
  verified: true as const,
})

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

export const answerOf = (name: Name, picture: string | null = PNG) =>
  name === 'gemini'
    ? json({
        status: 'completed',
        steps: [
          { type: 'thought', content: [{ type: 'text', text: 'thinking' }] },
          {
            type: 'model_output',
            content: picture
              ? [{ type: 'image', mime_type: 'image/png', data: picture }]
              : [{ type: 'text', text: 'I cannot draw that.' }],
          },
        ],
      })
    : json({ created: 1, data: picture ? [{ b64_json: picture }] : [] })
