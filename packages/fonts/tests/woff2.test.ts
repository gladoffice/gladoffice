// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, The package: WOFF2 decoding without WebAssembly glue that evals
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadFontkit } from '@gladoffice/pdf-text'
import { decompress } from 'woff2-encoder'
import { describe, expect, it } from 'vitest'
import { woff2ToSfnt } from '../src/woff2'
import { repoFont, tables } from './helpers'

const HOSTED = join(__dirname, '..', 'hosted')
/** the files of a family whose name sorts first */
const hosted = (slug: string, count = 2) =>
  readdirSync(join(HOSTED, slug))
    .filter((f) => f.endsWith('.woff2'))
    .sort()
    .slice(0, count)
    .map((f) => new Uint8Array(readFileSync(join(HOSTED, slug, f))))

/** Google's own decoder (woff2-encoder, a test-only dependency) is the reference. */
async function expectSameFont(woff2: Uint8Array) {
  const fontkit = await loadFontkit()
  const ours = await woff2ToSfnt(woff2)
  const google = await decompress(woff2)
  const a = fontkit.create(ours)
  const b = fontkit.create(google)
  expect(a.numGlyphs).toBe(b.numGlyphs)
  for (let i = 0; i < a.numGlyphs; i++) {
    const [ga, gb] = [a.getGlyph(i), b.getGlyph(i)]
    expect(ga.path.toSVG(), `glyph ${i}`).toBe(gb.path.toSVG())
    expect(ga.advanceWidth, `glyph ${i}`).toBe(gb.advanceWidth)
  }
  // every table but the two rebuilt with another (valid) encoding is the same
  const [ta, tb] = [tables(ours), tables(google)]
  expect([...ta.keys()].sort()).toEqual([...tb.keys()].sort())
  for (const [tag, at] of ta) {
    if (tag === 'glyf' || tag === 'loca' || tag === 'head') continue
    const bt = tb.get(tag)!
    expect(ours.subarray(at.at, at.at + at.length), tag).toEqual(
      google.subarray(bt.at, bt.at + bt.length),
    )
  }
}

// a few hundred glyphs per file, compared outline by outline
describe('WOFF2 decoding', { timeout: 60_000 }, () => {
  it('Xiaolai Hangul outlines survive WOFF2 decoding when rebuilt glyph offsets need long loca', async () => {
    const file = new Uint8Array(readFileSync(join(HOSTED, 'xiaolaisc', '9280cd1f469b4160.woff2')))
    await expectSameFont(file)
  })

  it('rebuilds the same glyphs and tables as Google’s decoder', async () => {
    // variable Latin with composites, a variable serif, a CJK shard
    for (const file of [...hosted('inter'), ...hosted('lora', 1), ...hosted('notosanssc', 1)])
      await expectSameFont(file)
  })

  it('every GladOffice font file is one the decoder reads', async () => {
    const fontkit = await loadFontkit()
    for (const slug of readdirSync(HOSTED).filter((f) => !f.includes('.'))) {
      for (const file of readdirSync(join(HOSTED, slug)).filter((f) => f.endsWith('.woff2'))) {
        const bytes = new Uint8Array(readFileSync(join(HOSTED, slug, file)))
        // some are TrueType files already: they pass through
        if (bytes[0] === 0 && bytes[1] === 1) continue
        const { directory } = fontkit.create(bytes) as unknown as {
          directory: { flavor: number; tables: Record<string, { transformed: boolean }> }
        }
        expect(directory.flavor, `${slug}/${file}`).not.toBe(0x74746366)
        expect(directory.tables.hmtx?.transformed, `${slug}/${file}`).toBeFalsy()
      }
    }
    const ttf = repoFont('Carlito-Regular.ttf')
    expect(await woff2ToSfnt(ttf)).toBe(ttf)
  })

  it('a damaged file is refused, not left hanging', async () => {
    const [file] = hosted('inter', 1)
    await expect(woff2ToSfnt(file!.subarray(0, 200))).rejects.toThrow()
    await expect(woff2ToSfnt(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow()
  })
})
