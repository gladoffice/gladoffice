// SPDX-License-Identifier: Apache-2.0
// The copied live preview (docs/spec/styles-site.md, The preview bar).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { withPreviewBar } from '../src/lib/preview.mjs'
import { CACHE } from '../src/lib/paths.mjs'

const EXPORT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>.gc-scheme{position:fixed}</style></head><body><button type="button" class="gc-scheme" data-scheme-toggle></button></body></html>`

/** runs the listener the build adds against a fake document and parent */
function listen(html: string) {
  const script = /<script data-preview-bar>([\s\S]*?)<\/script>/.exec(html)![1]!
  const attrs: Record<string, string> = {}
  let handler: (e: { source: unknown; data: unknown }) => void = () => {}
  const parent = {}
  runInNewContext(script, {
    parent,
    document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
    addEventListener: (type: string, fn: typeof handler) => {
      if (type === 'message') handler = fn
    },
  })
  return { attrs, parent, send: (source: unknown, data: unknown) => handler({ source, data }) }
}

it('the copied preview hides its own scheme toggle and takes the scheme from its parent', () => {
  const html = withPreviewBar(EXPORT)
  // the listener and the hiding rule come first in <head>, before the export's own styles
  expect(html.indexOf('data-preview-bar')).toBeLessThan(html.indexOf('.gc-scheme{position'))
  expect(html).toMatch(/\.gc-scheme\{display:none!important\}/)
  expect(withPreviewBar(html)).toBe(html)
  const { attrs, parent, send } = listen(html)
  send(parent, { type: 'gladoffice-scheme', scheme: 'dark' })
  expect(attrs['data-theme']).toBe('dark')
  send(parent, { type: 'gladoffice-scheme', scheme: 'light' })
  expect(attrs['data-theme']).toBe('light')
  // only its parent, and only the two schemes
  send({}, { type: 'gladoffice-scheme', scheme: 'dark' })
  send(parent, { type: 'gladoffice-scheme', scheme: 'red' })
  send(parent, 'dark')
  expect(attrs['data-theme']).toBe('light')
  expect(() => withPreviewBar('<html><body></body></html>')).toThrow()
  // a real render, when the cache has one, is drawn by the same exporter
  const dir = join(CACHE, 'previews')
  const first = (() => {
    try {
      const id = readdirSync(dir)[0]!
      const lang = readdirSync(join(dir, id)).find((name) => !name.includes('.'))
      return lang ? join(dir, id, lang, 'index.html') : undefined
    } catch {
      return undefined
    }
  })()
  if (first) {
    const real = withPreviewBar(readFileSync(first, 'utf8'))
    expect(real).toContain('data-scheme-toggle')
    expect(real).toContain('data-preview-bar')
  }
})
