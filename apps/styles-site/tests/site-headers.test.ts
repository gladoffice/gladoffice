// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO } from '../src/lib/paths.mjs'
import { siteHeaderRule } from '../scripts/site-headers.mjs'

describe('site headers', () => {
  it("each site's own Worker sends the app's site-wide headers with the site's own policy", () => {
    const app = readFileSync(join(REPO, 'apps', 'web', 'public', '_headers'), 'utf8')
    const rule = siteHeaderRule("default-src 'self'", app)
    expect(rule[0]).toBe('/*')
    for (const header of [
      'X-Content-Type-Options: nosniff',
      'Referrer-Policy: no-referrer',
      'Cross-Origin-Opener-Policy: same-origin',
      'Strict-Transport-Security: max-age=',
      'Cache-Control: no-cache',
      'Permissions-Policy: ',
    ])
      expect(
        rule.some((line) => line.startsWith(`  ${header}`)),
        header,
      ).toBe(true)
    // never the app's policy, its Trusted Types report or its require-corp
    expect(rule.filter((line) => line.includes('Content-Security-Policy'))).toEqual([
      "  Content-Security-Policy: default-src 'self'",
    ])
    expect(rule.join('\n')).not.toMatch(/Cross-Origin-Embedder-Policy|^\s+!/m)
    // the rule ends where the app's next rule starts
    expect(siteHeaderRule('x', '/*\n  A: b\n# note\n/assets/*\n  C: d\n')).toEqual([
      '/*',
      '  A: b',
      '  Content-Security-Policy: x',
    ])
  })
})
