// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const directories: string[] = []
afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
})
function check(start: number, score = 0.99) {
  const directory = mkdtempSync(resolve(tmpdir(), 'gladoffice-lighthouse-check-'))
  directories.push(directory)
  const path = resolve(directory, 'report.json')
  writeFileSync(
    path,
    JSON.stringify({
      categories: { performance: { score } },
      audits: {
        metrics: { details: { items: [{ observedFirstContentfulPaintTs: 1_100_000 }] } },
        'network-requests': {
          details: {
            debugData: { networkStartTimeTs: 1_000_000 },
            items: [{ url: 'https://example.invalid/engine.wasm', networkRequestTime: start }],
          },
        },
      },
    }),
  )
  return spawnSync(process.execPath, [resolve('../../tools/check-web-performance.mjs'), path], {
    encoding: 'utf8',
  })
}

describe('Lighthouse evidence validation', () => {
  it('rejects WASM requested before the observed first paint, using current report units', () => {
    const result = check(50)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('before first contentful paint')
  })
  it('accepts a post-paint WASM request with a qualifying score', () =>
    expect(check(150).status).toBe(0))
  it('does not let correct loading order hide a below-target performance score', () => {
    const result = check(150, 0.94)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('below the required 95')
  })
})
