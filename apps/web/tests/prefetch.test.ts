// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'

const base = 'https://gladoffice.test/'

function installBrowser(supportsPrefetch: boolean) {
  const appended: { rel: string; href: string }[] = []
  const fetched: string[] = []
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', new URL(base))
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
  vi.stubGlobal('document', {
    baseURI: base,
    head: { append: (link: { rel: string; href: string }) => appended.push(link) },
    createElement: () => ({
      rel: '',
      href: '',
      crossOrigin: '',
      relList: { supports: (token: string) => token === 'prefetch' && supportsPrefetch },
      setAttribute() {},
    }),
  })
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input)
    if (url.endsWith('editor-preload.json'))
      return new Response(JSON.stringify({ editors: { markdown: ['assets/markdown-a.js'] } }))
    fetched.push(url)
    return new Response('')
  })
  return { appended, fetched }
}

async function prefetchMarkdown() {
  vi.useFakeTimers()
  const { prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
  void prefetchEditor('markdown', true)
  startIdlePrefetch()
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('editor prefetch', () => {
  it('uses <link rel=prefetch> where the browser supports it', async () => {
    const browser = installBrowser(true)
    await prefetchMarkdown()
    await vi.waitFor(() =>
      expect(browser.appended.map((link) => link.href)).toEqual([`${base}assets/markdown-a.js`]),
    )
    expect(browser.fetched).toEqual([])
  })

  it('falls back to a same-origin fetch where rel=prefetch is unsupported (Safari)', async () => {
    const browser = installBrowser(false)
    await prefetchMarkdown()
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/markdown-a.js`]))
    expect(browser.appended).toEqual([])
  })
})
