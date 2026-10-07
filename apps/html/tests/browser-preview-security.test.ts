// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { safePreviewHtml, PREVIEW_CSP } from '../src/web/safe-preview'

const source =
  '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://tracker.invalid/refresh"><link rel="stylesheet" href="https://tracker.invalid/style"></head><body><h1 onclick="fetch(\'https://tracker.invalid/click\')" nonce="attacker">Heading</h1><script nonce="attacker">fetch("https://tracker.invalid/fetch")</script><script data-gx-inspector>steal()</script><a href="https://tracker.invalid/link" ping="https://tracker.invalid/ping">Link</a><form action="https://tracker.invalid/form"><button formaction="https://tracker.invalid/button">Go</button></form><noscript><meta http-equiv="refresh" content="0;url=https://tracker.invalid/noscript"></noscript></body></html>'

describe('browser-only offline HTML previews', () => {
  it('removes authored execution and navigation without changing the source string', () => {
    const before = source
    const output = safePreviewHtml(source)
    expect(output).toContain(PREVIEW_CSP.replaceAll('"', '&quot;'))
    expect(output).not.toContain('<script')
    expect(output).not.toContain('nonce="attacker"')
    expect(output).not.toContain('onclick=')
    expect(output).not.toContain('http-equiv="refresh"')
    expect(output).not.toContain('href="https:')
    expect(output).not.toContain('action=')
    expect(source).toBe(before)
  })
  it('adds exactly one fixed, nonce-authorized external inspector with separate numeric version', () => {
    const output = safePreviewHtml(source, 42)
    expect(output.match(/<script\b/g)).toHaveLength(1)
    expect(output).toMatch(/script-src 'nonce-[a-f0-9]{32}'/)
    expect(output).toMatch(
      /<script src="[^"]*inspector\.js[^\"]*" nonce="[a-f0-9]{32}" data-gladoffice-version="42"/,
    )
    expect(output).not.toContain('steal()')
    expect(output).not.toContain('fetch(')
    expect(output).toContain("connect-src 'none'")
    expect(output).not.toContain("script-src 'unsafe-inline'")
  })
  it('handles frameset documents and strips SVG navigation animation', () => {
    expect(() =>
      safePreviewHtml('<frameset><frame src="https://tracker.invalid"></frameset>', 1),
    ).not.toThrow()
    expect(
      safePreviewHtml(
        '<svg><a href="#x"><animate attributeName="href" to="https://tracker.invalid"/></a></svg>',
      ),
    ).not.toContain('<animate')
  })
  it('never enables scripts for an untrusted non-numeric inspector version', () => {
    expect(safePreviewHtml('<p>Text</p>', Number.NaN)).not.toContain('<script')
    expect(safePreviewHtml('<p>Text</p>', -1)).not.toContain('<script')
  })
})
