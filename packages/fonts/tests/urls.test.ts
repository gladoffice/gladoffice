// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Fonts site: every hosted font file has one URL, under the
// font base: the font site, the build's own fonts/ folder, or the package's own files.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fontFileUrl, fontsBase } from '../src/urls'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('font URLs', () => {
  it('fonts load from the font base URL', () => {
    // a deploy build: the font site
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/')
    expect(fontsBase()).toBe('https://font0.gladoffice.com/')
    expect(fontFileUrl('inter', 'faces.json')).toBe('https://font0.gladoffice.com/inter/faces.json')
    expect(fontFileUrl('mashanzheng', '0123456789abcdef.woff2')).toBe(
      'https://font0.gladoffice.com/mashanzheng/0123456789abcdef.woff2',
    )

    // a local build or the desktop app: the build's own fonts/ folder, beside the page
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'fonts/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.com/editor.html' })
    expect(fontFileUrl('inter', 'faces.json')).toBe('https://gladoffice.com/fonts/inter/faces.json')
    vi.stubGlobal('document', { baseURI: 'tauri://localhost/editor.html' })
    expect(fontFileUrl('inter', 'faces.json')).toBe('tauri://localhost/fonts/inter/faces.json')
    // a worker has no page: its chunk is in assets/, one folder below the build's root
    vi.stubGlobal('document', undefined)
    const chunk = new URL('../src/urls.ts', import.meta.url)
    expect(fontFileUrl('inter', 'faces.json')).toBe(
      new URL('../fonts/inter/faces.json', chunk).href,
    )
  })

  it('dev servers and unit tests read the package files', () => {
    vi.stubEnv('GLADOFFICE_FONTS_URL', '')
    const url = fontFileUrl('inter', 'faces.json')
    expect(url).toMatch(/\/packages\/fonts\/hosted\/inter\/faces\.json$/)
    expect(existsSync(fileURLToPath(url))).toBe(true)
  })
})
