// SPDX-License-Identifier: Apache-2.0
// The code layer's page the CLI serves for --run-code (docs/spec/code-layer.md, 8).
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { codePage, codePageFile } from '../src/code-page'

it("the CLI's code page runs only its own and blob scripts and connects nowhere", async () => {
  const page = codePageFile('window.x = "</script>"')
  const html = new TextDecoder().decode(page.bytes)
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)
  expect(scripts).toHaveLength(2)
  const csp = page.headers!['Content-Security-Policy']!
  const hashes = scripts.map((s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`)
  expect(csp).toContain(`script-src ${hashes.join(' ')} blob:;`)
  expect(csp).toContain("default-src 'none'")
  expect(csp).toContain("connect-src 'none'")
  expect(csp).toContain('frame-ancestors https://page.gladoffice.invalid;')
  expect(csp).toMatch(/sandbox allow-scripts$/)
  // the receiver takes the port from the CLI's page only
  expect(scripts[1]).toContain('event.origin !== "https://page.gladoffice.invalid"')
  expect(page.headers!['Cross-Origin-Embedder-Policy']).toBe('require-corp')
  expect(await codePage('/other.html')).toBeUndefined()
})
