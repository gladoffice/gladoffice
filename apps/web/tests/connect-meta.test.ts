// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The connect-src a page narrows itself to at startup (docs/spec/architecture.md,
// Connections narrowed at startup).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  APPLIED_SOURCES_KEY,
  CONNECT_LOOPBACK,
  PROVIDER_API_ORIGINS,
  writeAddedHosts,
} from '@gladoffice/ai-web/connect-hosts'
import { connectSources, installConnectMeta, narrows } from '../src/connect-meta'

const SITES = {
  GLADOFFICE_FONTS_URL: 'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
  GLADOFFICE_TEMPLATES_URL: 'https://tmpl0.gladoffice.com/',
  GLADOFFICE_IMAGES_URL:
    'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/',
  GLADOFFICE_MUSIC_URL: '',
}
type Host = typeof globalThis & {
  [APPLIED_SOURCES_KEY]?: string[]
  __TAURI_INTERNALS__?: unknown
  __GLADOFFICE_MOBILE__?: unknown
}

afterEach(() => {
  localStorage.clear()
  document.head.replaceChildren()
  delete (globalThis as Host)[APPLIED_SOURCES_KEY]
  delete (globalThis as Host).__TAURI_INTERNALS__
  vi.unstubAllGlobals()
})

describe('connections narrowed at startup', () => {
  it('narrows connect-src to our sites, the providers, local http and the added hosts', () => {
    const sources = connectSources(SITES, 'https://gladoffice.com/app', ['https://llm.example.net'])
    expect(sources.slice(0, 2)).toEqual(["'self'", 'blob:'])
    for (const site of [
      'https://font0.gladoffice.com',
      'https://font1.gladoffice.com',
      'https://tmpl0.gladoffice.com',
      'https://img0.gladoffice.com',
      'https://img1.gladoffice.com',
      'https://img2.gladoffice.com',
      ...PROVIDER_API_ORIGINS,
      ...CONNECT_LOOPBACK,
      'https://llm.example.net',
    ])
      expect(sources).toContain(site)
    expect(sources).not.toContain('https:')
    // the only wildcard is a provider's API domain
    expect(sources.filter((s) => s.includes('*.'))).toEqual(['https://*.maas.aliyuncs.com'])
    expect(sources.some((s) => s === '*' || s === 'https:' || s === 'data:')).toBe(false)
    expect(new Set(sources).size).toBe(sources.length)
    // a site on the page's own origin (a build without site variables) is 'self'
    const own = connectSources(
      { GLADOFFICE_FONTS_URL: 'fonts/', GLADOFFICE_TEMPLATES_URL: 'templates/' },
      'https://gladoffice.com/',
      [],
    )
    expect(own.filter((s) => s.includes('gladoffice.com'))).toEqual([])
  })

  it('a website can be published to GitHub from the page', () => {
    expect(connectSources({}, 'https://gladoffice.com/', [])).toContain('https://api.github.com')
  })

  it('every source the meta allows is allowed by _headers', () => {
    const headers = readFileSync(resolve(__dirname, '../public/_headers'), 'utf8')
    const csp = /^\s*Content-Security-Policy: (.*)$/m.exec(headers)![1]!
    const allowed = /connect-src ([^;]*)/.exec(csp)![1]!.trim().split(/\s+/)
    for (const source of connectSources(SITES, 'https://gladoffice.com/', ['https://a.example'])) {
      const ok =
        allowed.includes(source) || (source.startsWith('https://') && allowed.includes('https:'))
      expect(ok, source).toBe(true)
    }
  })

  it('inserts one meta policy and records what it allows', () => {
    writeAddedHosts(['https://llm.example.net'])
    installConnectMeta({ ...SITES, DEV: false })
    const metas = document.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')
    expect(metas).toHaveLength(1)
    const content = metas[0]!.getAttribute('content')!
    expect(content.startsWith("connect-src 'self' blob: ")).toBe(true)
    expect(content).toContain('https://llm.example.net')
    expect(content).not.toMatch(/;|default-src|script-src/)
    expect((globalThis as Host)[APPLIED_SOURCES_KEY]).toEqual(content.slice(12).split(' '))
  })

  it('inserts nothing in the desktop app or on the dev server', () => {
    expect(narrows({ DEV: true })).toBe(false)
    expect(narrows({ DEV: false })).toBe(true)
    // the mobile app's Tauri IPC
    ;(globalThis as Host).__TAURI_INTERNALS__ = {}
    ;(globalThis as Host).__GLADOFFICE_MOBILE__ = 'android'
    expect(narrows({ DEV: false })).toBe(false)
    delete (globalThis as Host).__TAURI_INTERNALS__
    delete (globalThis as Host).__GLADOFFICE_MOBILE__
    vi.stubGlobal('gladofficeDesktop', {})
    expect(narrows({ DEV: false })).toBe(false)
    installConnectMeta({ ...SITES, DEV: false })
    expect(document.head.querySelector('meta')).toBeNull()
    expect((globalThis as Host)[APPLIED_SOURCES_KEY]).toBeUndefined()
  })

  it('every page entry narrows connections before loading the app', () => {
    for (const entry of ['src/main.ts', 'src/editor-runtime.ts']) {
      const imports = [
        ...readFileSync(resolve(__dirname, '..', entry), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\/\/.*$/gm, '')
          .matchAll(/^import\s+(?:[^'"]*from\s+)?['"]([^'"]+)['"]/gm),
      ].map((m) => m[1])
      const migration = entry === 'src/main.ts' ? ['./settings/migrate-on-startup'] : []
      expect(imports.slice(0, 2 + migration.length), entry).toEqual([
        '@gladoffice/platform/trusted-types-default',
        ...migration,
        './connect-meta',
      ])
    }
  })
})
