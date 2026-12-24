// SPDX-License-Identifier: Apache-2.0
// What `convert --to remotion` tells of the page's export (docs/spec/video.md, 13), without a
// browser; the export itself is a row of conversion-matrix.test.ts.
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const LEFT_OUT = [{ name: 'Scene 2', what: 'transition' }]
vi.mock(import('../src/formats/headless-export'), async (original) => ({
  ...(await original()),
  headlessExport: (async () => ({
    bytes: new Uint8Array([1]),
    made: { bytes: 1, missingFonts: ['Nowhere Sans'], leftOut: LEFT_OUT },
    fonts: { gladoffice: [], machine: [], missing: [] },
  })) as never,
}))

it('convert glad to remotion names the motion and the fonts it leaves out', async () => {
  const clip = join(tempDir(), 'clip.glad')
  const made = await run([
    'design',
    'create',
    '--kind',
    'video',
    '--blank',
    '640x360',
    '--out',
    clip,
  ])
  expect(made.code, made.stdout + made.stderr).toBe(0)
  const r = await run(['convert', clip, '--to', 'remotion', '--json'])
  expect(r.code, r.stdout).toBe(0)
  const { detail, output_path, warnings } = r.json()
  expect(output_path).toMatch(/clip-remotion\.zip$/)
  expect(detail.lossy).toEqual(LEFT_OUT)
  expect(warnings).toMatchObject([
    { code: 'fonts_not_embedded', message: expect.stringContaining('Nowhere Sans') },
  ])
})
