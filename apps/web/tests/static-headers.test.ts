// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'

describe('shipped static headers', () => {
  const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
  it('applies the real CSP to both shell and editor frames', () => {
    for (const path of ['/', '/index.html', '/editor.html']) {
      const headers = headersForPath(rules, path)
      expect(headers['Content-Security-Policy']).toContain("script-src 'self' 'wasm-unsafe-eval'")
      expect(headers['Content-Security-Policy']).not.toContain("'unsafe-eval'")
      expect(headers['Content-Security-Policy']).toContain("img-src 'self' data: blob:;")
      // video and audio embedded in documents play from data and blob URLs
      expect(headers['Content-Security-Policy']).toContain("media-src 'self' data: blob:;")
    }
  })
  it('allows no form submissions from any page', () => {
    for (const path of ['/', '/index.html', '/editor.html'])
      expect(headersForPath(rules, path)['Content-Security-Policy']).toContain(
        "form-action 'none';",
      )
  })
  it('isolates every page across origins, for the threaded office-format converter', () => {
    for (const path of [
      '/',
      '/index.html',
      '/editor.html',
      '/assets/x.js',
      '/convert/writer/a.bin',
    ]) {
      const headers = headersForPath(rules, path)
      expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin')
      expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    }
  })
  it('serves nested WASM with the right MIME and immutable asset caching', () => {
    const headers = headersForPath(rules, '/assets/engine-1234.wasm')
    expect(headers['Content-Type']).toBe('application/wasm')
    expect(headers['Cache-Control']).toContain('immutable')
    expect(headers['Vary']).toBe('Accept-Encoding')
  })
  it('revalidates the worker and serves attribution as readable plain text', () => {
    expect(headersForPath(rules, '/sw.js')['Cache-Control']).toBe('no-cache')
    expect(headersForPath(rules, '/licenses/NOTICE')['Content-Type']).toBe(
      'text/plain; charset=utf-8',
    )
  })
  it('permits explicit loopback AI endpoints without allowing arbitrary insecure HTTP', () => {
    const policy = headersForPath(rules, '/')['Content-Security-Policy']
    expect(policy).toContain("connect-src 'self' blob: https:")
    expect(policy).toContain('http://localhost:*')
    expect(policy).toContain('http://127.0.0.1:*')
    expect(policy).not.toContain(' https: http:;')
  })
})
