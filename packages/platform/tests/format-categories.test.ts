// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { canonical, categoryOf, FORMAT_CATEGORIES, mapGroups } from '../src/format-categories'

describe('format categories (conversions.md 10.8)', () => {
  it("categoryOf maps other spellings to their format's category", () => {
    expect(canonical('.JPEG')).toBe('jpg')
    expect(canonical('tif')).toBe('tiff')
    expect(categoryOf('jpeg')).toBe('picture')
    expect(categoryOf('docx')).toBe('document')
    expect(categoryOf('htm')).toBe('code')
    expect(categoryOf('nope')).toBe('other')
    // macro and template variants with their family; camera RAW, JPEG XL and TGA are pictures
    for (const [ext, category] of Object.entries({
      dotm: 'document',
      xltm: 'spreadsheet',
      xlam: 'spreadsheet',
      potm: 'presentation',
      ppsm: 'presentation',
      jxl: 'picture',
      tga: 'picture',
      cr2: 'picture',
      cr3: 'picture',
      nef: 'picture',
      arw: 'picture',
      orf: 'picture',
      rw2: 'picture',
      raf: 'picture',
      dng: 'picture',
      vsdx: 'vector',
      vsd: 'vector',
      fbz: 'ebook',
      pub: 'vector',
      lottie: 'video',
    }))
      expect(categoryOf(ext), ext).toBe(category)
    expect(FORMAT_CATEGORIES[0]).toBe('document')
    expect(FORMAT_CATEGORIES.at(-1)).toBe('other')
  })

  it("mapGroups puts each format once in its category's box in category order", () => {
    const pairs = [
      { from: 'png', to: 'pdf' },
      { from: 'docx', to: 'pdf' },
      { from: 'docx', to: 'odt' },
      { from: 'zzz', to: 'docx' },
    ]
    const groups = mapGroups(pairs)
    expect(groups.map((g) => g.category)).toEqual(['document', 'pdf', 'picture', 'other'])
    expect(groups[0]!.formats.map((f) => f.ext)).toEqual(['docx', 'odt'])
    expect(groups[0]!.formats[0]!.targets).toEqual([pairs[1], pairs[2]])
    expect(groups[1]!.formats).toEqual([{ ext: 'pdf', targets: [] }])
  })
})
