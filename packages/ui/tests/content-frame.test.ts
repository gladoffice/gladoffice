// SPDX-License-Identifier: Apache-2.0
// The content origin each app derives from its own address (docs/spec/architecture.md,
// Outside content).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { contentOrigin } from '../src/content-frame'

const at = (href: string) => {
  const { protocol, hostname, port } = new URL(href)
  vi.stubGlobal('location', { protocol, hostname, port })
}

describe('the content origin', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('a local app frames its own scheme and host, ten ports up; a site its usercontent host', () => {
    at('http://127.0.0.1:4179/')
    expect(contentOrigin()).toBe('http://127.0.0.1:4189')
    at('http://localhost:4173/')
    expect(contentOrigin()).toBe('http://localhost:4183')
    // a preview on the LAN, by its address, over HTTPS
    at('https://192.168.1.3:4443/')
    expect(contentOrigin()).toBe('https://192.168.1.3:4453')
    at('http://[::1]:4174/')
    expect(contentOrigin()).toBe('http://[::1]:4184')
    at('https://gladoffice.com/')
    expect(contentOrigin()).toBe('https://usercontent.gladoffice.com')
    at('https://www.example.org/')
    expect(contentOrigin()).toBe('https://usercontent.example.org')
  })

  it('the desktop app frames its content scheme; Tauri on Windows as plain http', () => {
    at('app://gladoffice/')
    vi.stubGlobal('gladofficeDesktop', {})
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
    expect(contentOrigin()).toBe('gladoffice-content://localhost')
    vi.stubGlobal('gladofficeDesktop', undefined)
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    expect(contentOrigin()).toBe('http://gladoffice-content.localhost')
  })
})
