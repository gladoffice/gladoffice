// SPDX-License-Identifier: Apache-2.0
// What the build writes for /open (docs/spec/open-api.md, 3, 4 and 6).
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openPage, writeOpenPage } from '../config/open-page'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'

let dist: string
const read = (file: string) => readFileSync(join(dist, file), 'utf8')
const headers = (path: string) => headersForPath(parseStaticHeaders(read('_headers')), path)

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'gladoffice-open-'))
  cpSync(resolve(import.meta.dirname, '../public/_headers'), join(dist, '_headers'))
})
afterEach(() => rmSync(dist, { recursive: true }))

it('only /open keeps the link to its opener, and it may connect nowhere', () => {
  writeOpenPage(dist, false)
  expect(headers('/open')['Cross-Origin-Opener-Policy']).toBe('unsafe-none')
  for (const path of ['/', '/editor.html', '/open.js', '/about'])
    expect(headers(path)['Cross-Origin-Opener-Policy'], path).toBe('same-origin')
  const policy = headers('/open')['Content-Security-Policy']!
  expect(policy).toMatch(/^default-src 'none'; script-src 'self';/)
  expect(policy).toContain("frame-ancestors 'none'")
  expect(policy).toContain("trusted-types 'none'")
  expect(policy).not.toMatch(/connect-src|unsafe|https:/)
  expect(headers('/open')['Referrer-Policy']).toBe('no-referrer')
  // no script or style in the markup, which the policy would refuse
  expect(read('open.html')).not.toMatch(/<style|style=|<script(?![^>]*src=)/)
  expect(read('open.css')).toContain('--surface')
  // every language is in it
  for (const lang of ['fr', 'zh-TW', 'ar'])
    expect(read('open.js')).toMatch(new RegExp(`"?${lang}"?:`))
})

it('the desktop and mobile apps have no such page', () => {
  const close = openPage(dist, false, false).closeBundle as () => void
  close()
  expect(existsSync(join(dist, 'open.html'))).toBe(false)
  expect(read('_headers')).not.toContain('/open')
})

it('the build has the download only with its switch', () => {
  writeOpenPage(dist, false)
  expect(read('open.js')).not.toContain('fetch(')
  writeOpenPage(dist, true)
  expect(read('open.js')).toContain('fetch(')
})
