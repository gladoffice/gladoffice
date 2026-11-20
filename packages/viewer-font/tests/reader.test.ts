// SPDX-License-Identifier: Apache-2.0
// The Font viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import { fontReader } from '../src/reader'
import type { FontInfo } from '../src/sfnt'

const info: FontInfo = {
  family: 'Test Sans',
  style: 'Regular',
  version: 'Version 1.000',
  designer: 'A. Designer',
  license: 'SIL Open Font License 1.1',
  glyphCount: 120,
  unitsPerEm: 1000,
  cff: false,
  axes: [{ tag: 'wght', name: 'Weight', min: 100, default: 400, max: 900 }],
  chars: [0x41, 0x42, 0x43, 0x3b1, 0x3b2, 0x4e00],
}

test('the reader describes the file and reads each part', async () => {
  const reader = fontReader(info, 'woff2')
  expect(await reader.info()).toMatchObject({
    family: 'Test Sans',
    style: 'Regular',
    format: 'woff2',
    outlines: 'TrueType',
    glyphs: 120,
    characters: 6,
    parts: ['info', 'coverage'],
  })
  expect((await reader.read({ part: 'info', limit: 20_000 })).data).toMatchObject({
    designer: 'A. Designer',
    license: 'SIL Open Font License 1.1',
    unitsPerEm: 1000,
  })
  const coverage = (await reader.read({ part: 'coverage', limit: 20_000 })).data
  expect(coverage).toEqual({
    scripts: ['Latin', 'Greek', 'Han'],
    blocks: [
      { block: 'Basic Latin', characters: 3 },
      { block: 'Greek and Coptic', characters: 2 },
      { block: 'CJK Unified Ideographs', characters: 1 },
    ],
    axes: info.axes,
  })
  await expect(reader.read({ part: 'glyphs', limit: 20_000 })).rejects.toThrow(/coverage/)
})

test("the reader lists a collection's faces", async () => {
  const faces = [
    { family: 'Test Sans', style: 'Regular' },
    { family: 'Test Sans', style: 'Bold' },
  ]
  const reader = fontReader(info, 'collection', faces)
  expect(await reader.info()).toMatchObject({ format: 'collection', faces })
  expect((await reader.read({ part: 'info', limit: 20_000 })).data).toMatchObject({ faces })
})
