// SPDX-License-Identifier: MIT
// docs/spec/architecture.md, Templates: a build loads templates as files, from the
// template site or from its own templates/ folder.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadTemplate } from './index'

const site = 'https://tmpl.example.test/'
const template = {
  id: 'poster-x',
  pages: [{ id: 'p', elements: [{ id: 'a', type: 'image', src: 'asset:sea view.webp' }] }],
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('template site', () => {
  it('loads a template and its pictures from the template site', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const fetch = vi.fn(async () => new Response(JSON.stringify(template)))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`${site}poster-x.json`)
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe(`${site}img/sea%20view.webp`)
  })

  it("loads a template and its pictures from the build's own templates folder", async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'templates/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.test/app/editor.html' })
    const fetch = vi.fn(async () => new Response(JSON.stringify(template)))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
      'https://gladoffice.test/app/templates/poster-x.json',
    )
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe('https://gladoffice.test/app/templates/img/sea%20view.webp')
  })

  it('says which template the template site could not serve', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    await expect(loadTemplate('gone')).rejects.toThrow('Template gone: HTTP 404')
  })
})
