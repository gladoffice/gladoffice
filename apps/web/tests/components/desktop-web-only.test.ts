// SPDX-License-Identifier: Apache-2.0
// The desktop app carries every file and installs itself: the web build's install and
// offline features never show or run there (docs/spec/desktop.md, Web-only features).
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { app: 'desktop' },
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('desktop app', () => {
  it('the desktop app shows none of the web-only install and offline features', async () => {
    const fetched: string[] = []
    const listened: string[] = []
    const register = vi.fn(async () => undefined)
    vi.stubEnv('PROD', true)
    const addEventListener = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type, ...rest) => {
      listened.push(type)
      addEventListener(type, ...rest)
    })
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15',
      serviceWorker: { register, addEventListener: () => {} },
    })
    // a webview may well report a standalone display
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    vi.stubGlobal('fetch', async (input: URL | string) => {
      fetched.push(String(input))
      return new Response('{}')
    })

    // no service worker, so no update or offline-cache notices
    const { registerServiceWorker } = await import('../../src/service-worker')
    const onUpdate = vi.fn()
    const onCacheError = vi.fn()
    registerServiceWorker(onUpdate, onCacheError, 'desktop')
    expect(register).not.toHaveBeenCalled()

    // no idle prefetch and no download progress when an editor opens
    const prefetch = await import('../../src/prefetch')
    prefetch.startIdlePrefetch(true)
    await prefetch.prefetchEditor('docs', 'all')
    prefetch.prefetchRecent(['sheets', 'slides'])
    const progress = vi.fn()
    await prefetch.downloadEditor('docs', progress)
    expect(fetched).toEqual([])
    expect(progress).not.toHaveBeenCalled()

    // no install entry, hint, prompt or guide; no offline-mode download; no Safari notice
    const install = await import('../../src/lib/install.svelte')
    install.watchInstall()
    expect(listened).not.toContain('beforeinstallprompt')
    expect(install.install.installed).toBe(false)
    expect(install.installEntry()).toBe(false)
    expect(install.installHintShown()).toBe(false)
    expect(install.install.copiesExpire).toBe(false)
    const { resumesFullDownload } = await import('../../src/install')
    expect(resumesFullDownload({ app: 'desktop', standalone: true, mode: 'full' })).toBe(false)
    expect(resumesFullDownload({ app: undefined, standalone: true, mode: 'full' })).toBe(true)
    expect(onUpdate).not.toHaveBeenCalled()
    expect(onCacheError).not.toHaveBeenCalled()
  })
})
