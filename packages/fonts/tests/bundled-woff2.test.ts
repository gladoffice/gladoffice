// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Bundled metric-compatible faces: WOFF2 to draw, TrueType to embed
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadFontkit } from '@gladoffice/pdf-text'
import { decompress } from 'woff2-encoder'
import { describe, expect, it, vi } from 'vitest'
import { woff2ToSfnt } from '../src/woff2'
import { tables } from './helpers'

const REPO = join(__dirname, '..', '..', '..')
const FOLDERS = ['packages/ui/src/fonts']
/** every bundled TrueType face, by its repository path without the extension */
const FACES = FOLDERS.flatMap((folder) =>
  readdirSync(join(REPO, folder))
    .filter((file) => file.endsWith('.ttf'))
    .sort()
    .map((file) => join(folder, file.slice(0, -'.ttf'.length))),
)
const read = (path: string) => new Uint8Array(readFileSync(join(REPO, path)))

/** the bytes of one table */
const table = (font: Uint8Array, tag: string) => {
  const entry = tables(font).get(tag)!
  return font.subarray(entry.at, entry.at + entry.length)
}

type Font = {
  numGlyphs: number
  unitsPerEm: number
  ascent: number
  descent: number
  lineGap: number
  getGlyph(id: number): { advanceWidth: number; path: { toSVG(): string } }
}

describe('bundled WOFF2 faces', { timeout: 300_000 }, () => {
  it('are the 20 metric-compatible faces', () => {
    expect(FACES.map((face) => face.split('/').pop())).toEqual([
      'Caladea-Bold',
      'Caladea-BoldItalic',
      'Caladea-Italic',
      'Caladea-Regular',
      'Carlito-Bold',
      'Carlito-BoldItalic',
      'Carlito-Italic',
      'Carlito-Regular',
      ...['Mono', 'Sans', 'Serif'].flatMap((kind) =>
        ['Bold', 'BoldItalic', 'Italic', 'Regular'].map((style) => `Liberation${kind}-${style}`),
      ),
    ])
  })

  it('bundled WOFF2 faces keep their TrueType glyphs, advances, line metrics and tables', async () => {
    const fontkit = await loadFontkit()
    for (const face of FACES) {
      expect(
        existsSync(join(REPO, `${face}.woff2`)),
        `${face}.woff2 (node packages/fonts/tools/woff2.mjs)`,
      ).toBe(true)
      const ttf = read(`${face}.ttf`)
      const woff2 = read(`${face}.woff2`)
      expect(woff2.length, face).toBeLessThan(ttf.length)
      // Google's decoder is the reference
      const decoded = await decompress(woff2)
      const [a, b] = [fontkit.create(ttf), fontkit.create(decoded)] as unknown as [Font, Font]
      expect(b.numGlyphs, face).toBe(a.numGlyphs)
      expect([b.unitsPerEm, b.ascent, b.descent, b.lineGap], face).toEqual([
        a.unitsPerEm,
        a.ascent,
        a.descent,
        a.lineGap,
      ])
      for (let id = 0; id < a.numGlyphs; id++) {
        const [ga, gb] = [a.getGlyph(id), b.getGlyph(id)]
        expect(gb.advanceWidth, `${face} glyph ${id}`).toBe(ga.advanceWidth)
        expect(gb.path.toSVG(), `${face} glyph ${id}`).toBe(ga.path.toSVG())
      }
      // every table but the glyph data WOFF2 re-encodes is byte for byte the same; the
      // encoder drops a digital signature (DSIG, Caladea's), which no longer matches
      const tags = [...tables(ttf).keys()].filter((tag) => tag !== 'DSIG').sort()
      expect([...tables(decoded).keys()].sort(), face).toEqual(tags)
      for (const tag of tags) {
        if (tag === 'glyf' || tag === 'loca' || tag === 'head') continue
        expect(table(decoded, tag), `${face} ${tag}`).toEqual(table(ttf, tag))
      }
      // head differs only in its checksum adjustment and the lossless-conversion flag (bit 11)
      const [ha, hb] = [table(ttf, 'head').slice(), table(decoded, 'head').slice()]
      for (const head of [ha, hb]) {
        head.fill(0, 8, 12)
        head[16]! &= ~0x08
      }
      expect(hb, `${face} head`).toEqual(ha)
    }
  })

  it('our own decoder reads them as Google’s does', async () => {
    const fontkit = await loadFontkit()
    for (const face of FACES.filter((f) => /Regular$/.test(f))) {
      const woff2 = read(`${face}.woff2`)
      const [a, b] = [
        fontkit.create(await woff2ToSfnt(woff2)),
        fontkit.create(await decompress(woff2)),
      ] as unknown as [Font, Font]
      expect(a.numGlyphs, face).toBe(b.numGlyphs)
      for (let id = 0; id < a.numGlyphs; id++)
        expect(a.getGlyph(id).path.toSVG(), `${face} glyph ${id}`).toBe(b.getGlyph(id).path.toSVG())
    }
  })

  it('the bundled metric faces draw from WOFF2 and embed from TrueType', () => {
    // what the browser draws: every url() of these stylesheets is a WOFF2 file that exists
    for (const css of [
      'packages/ui/src/fonts/office.css',
      'apps/docs/src/renderer/fonts/fonts.css',
      'apps/sheets/src/renderer/styles.css',
    ]) {
      const text = readFileSync(join(REPO, css), 'utf8')
      const urls = [...text.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map((m) => m[2]!)
      const fonts = urls.filter((url) => /\.(ttf|otf|woff2?)$/i.test(url))
      expect(fonts.length, css).toBeGreaterThan(0)
      for (const url of fonts) expect(url, css).toMatch(/\.woff2$/)
      for (const url of fonts) {
        const file = url.startsWith('@gladoffice/ui/fonts/')
          ? join('packages/ui/src/fonts', url.slice('@gladoffice/ui/fonts/'.length))
          : join(dirname(css), url)
        expect(existsSync(join(REPO, file)), url).toBe(true)
      }
      expect(text, css).not.toMatch(/format\(['"]?truetype/)
    }
    for (const source of [
      'apps/sheets/src/renderer/cell-font-fallback.ts',
      'packages/artboard/src/fonts/office.ts',
    ]) {
      const text = readFileSync(join(REPO, source), 'utf8')
      expect(text, source).not.toMatch(/\.ttf\?url|format\("truetype"\)/)
    }
    // the shared sheet is the package export both editors import; Sheets reaches into no Docs file
    for (const entry of ['apps/docs/src/web/mount.ts', 'apps/sheets/src/web/index.ts'])
      expect(readFileSync(join(REPO, entry), 'utf8'), entry).toContain(
        "import '@gladoffice/ui/fonts/office.css'",
      )
    expect(readFileSync(join(REPO, 'apps/sheets/src/web/index.ts'), 'utf8')).not.toMatch(
      /docs\/src\//,
    )
    // what the PDF exports embed: the TrueType files
    for (const source of [
      'apps/docs/src/web/pdf-export/faces.ts',
      'apps/sheets/src/web/pdf-fonts.ts',
    ]) {
      const text = readFileSync(join(REPO, source), 'utf8')
      expect(text, source).toMatch(/Carlito-Regular\.ttf\?url/)
      expect(text, source).not.toMatch(/\.woff2\?url/)
    }
  })
})

describe('WOFF2 limits', () => {
  it('a WOFF2 whose tables state more than 256 MB in all is refused before it is decompressed', async () => {
    const { woff2ToSfntWith } = await import('../src/woff2')
    const decompress = vi.fn()
    const font = {
      directory: {
        flavor: 0x00010000,
        tables: {
          glyf: {
            tag: 'glyf',
            offset: 0,
            length: 0xffffffff,
            transformVersion: 0,
            transformed: false,
          },
        },
      },
      stream: { buffer: new Uint8Array(0) },
      _decompress: decompress,
    }
    // the brotli decoder allocates the stated total before it decodes a byte
    expect(() =>
      woff2ToSfntWith({ create: () => font }, new Uint8Array([0x77, 0x4f, 0x46, 0x32])),
    ).toThrow(/too large/)
    expect(decompress).not.toHaveBeenCalled()
  })
})
