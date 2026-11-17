// SPDX-License-Identifier: Apache-2.0
// The Batch convert page's formats map data (docs/spec/conversions.md, 10.8).
import { describe, expect, it } from 'vitest'
import { targetsFor } from '@gladoffice/platform/conversions'
import { listFile } from '../src/convert-plan'
import { listedPairs, tablePairs } from '../src/convert-map'

const file = (name: string) => new File(['x'], name)

describe('convert map data', () => {
  it("the map's pairs are the table's real targets with other spellings merged", () => {
    const pairs = tablePairs()
    const from = (ext: string) => pairs.filter((p) => p.from === ext).map((p) => p.to)
    const docx = targetsFor('a.docx')
      .filter(({ target }) => target.via !== 'ui' && target.ext !== 'docx')
      .map(({ target }) => target.ext)
    expect(from('docx').sort()).toEqual([...new Set(docx)].sort())
    // jpeg is jpg, tif is tiff: one chip each, and the written extension is kept
    expect(pairs.some((p) => p.from === 'jpeg' || p.to === 'jpeg')).toBe(false)
    expect(pairs.find((p) => p.from === 'png' && p.to === 'tiff')?.ext).toBe('tif')
    // never a format to itself, each pair once
    expect(pairs.some((p) => p.from === p.to)).toBe(false)
    const keys = pairs.map((p) => `${p.from}>${p.to}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('listed files limit the map to their formats and targets', () => {
    const pairs = listedPairs([
      listFile(file('a.docx')),
      listFile(file('b.JPEG')),
      listFile(file('c.bin')),
    ])
    expect([...new Set(pairs.map((p) => p.from))].sort()).toEqual(['docx', 'jpg'])
    expect(pairs.filter((p) => p.from === 'docx').map((p) => p.to)).toContain('pdf')
    expect(pairs.filter((p) => p.from === 'jpg').map((p) => p.to)).toContain('png')
  })
})
