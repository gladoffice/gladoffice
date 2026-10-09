// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createText } from '../utils/factory'
import { extractHtml, generateSemanticCode, semanticPrompt, type SemanticRequest } from './semantic'

function site() {
  const doc = createDocument({ width: 1440, height: 1024, name: 'Bakery' })
  doc.kind = 'site'
  doc.pages[0]!.elements.push(
    createText({ text: 'Fresh bread daily', fontFamily: 'Fraunces', color: '#7a3e1d' }),
  )
  return doc
}

describe('semantic code from a web design', () => {
  it('describes the design: its texts, colours and fonts', () => {
    const prompt = semanticPrompt(site(), 'site')
    expect(prompt).toContain('Fresh bread daily')
    expect(prompt).toContain('Fraunces')
    expect(prompt.toLowerCase()).toContain('#7a3e1d')
  })

  it('sends the description and a render, and returns the HTML file of the reply', async () => {
    const complete = vi.fn(
      async (_request: SemanticRequest) =>
        'Here it is:\n```html\n<!doctype html><title>Bakery</title><main>Hi</main>\n```',
    )
    const render = vi.fn(async () => ({ base64: 'iVBOR', mime: 'image/png' }))
    const html = await generateSemanticCode(site(), 'site', { complete, renderFirstPage: render })
    expect(html).toBe('<!doctype html><title>Bakery</title><main>Hi</main>\n')
    const request = complete.mock.calls[0]![0]
    expect(request.system).toMatch(/semantic/i)
    expect(request.text).toContain('Fresh bread daily')
    expect(request.image).toEqual({ base64: 'iVBOR', mime: 'image/png' })
  })

  it('takes a bare HTML reply, and refuses a reply without one', async () => {
    expect(extractHtml('<!DOCTYPE html><p>x</p>')).toBe('<!DOCTYPE html><p>x</p>\n')
    await expect(
      generateSemanticCode(site(), 'site', {
        complete: async () => 'Sorry, I cannot.',
        renderFirstPage: async () => undefined,
      }),
    ).rejects.toThrow(/no HTML/)
  })
})
