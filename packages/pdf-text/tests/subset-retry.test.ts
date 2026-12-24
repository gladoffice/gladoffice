// SPDX-License-Identifier: Apache-2.0
// The subsetter's WASM download that failed (docs/spec/quality.md, Bad networks).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { subsetter } from '../src'

const repo = resolve(import.meta.dirname, '../../..')

it('a font is embedded once the network is back, after its first try failed', async () => {
  const font = new Uint8Array(
    readFileSync(resolve(repo, 'apps/pdf/tests/fixtures/fonts/NotoSansSC-Test.ttf')),
  )
  let tries = 0
  const own = subsetter(async () => {
    if (++tries === 1) throw new TypeError('Failed to fetch')
    return readFileSync(resolve(repo, 'node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'))
  })
  // two fonts at once: both hear that the download failed
  const both = await Promise.allSettled([own.subset(font, 'A'), own.subset(font, 'B')])
  expect(both.map((r) => r.status === 'rejected' && r.reason.message)).toEqual([
    'Failed to fetch',
    'Failed to fetch',
  ])
  expect((await own.subset(font, 'A')).length).toBeGreaterThan(100)
  await own.subset(font, 'B')
  expect(tries).toBe(2)
})
