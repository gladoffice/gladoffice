// SPDX-License-Identifier: Apache-2.0
// The script fallbacks the npm package carries (docs/spec/fonts.md, Script fallback): with an
// empty hosted fonts folder the CLI draws only them, as an install without the fonts pack does.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { newScore, serializeText } from '@gladoffice/music-core'
import { PDF_FALLBACK_FAMILIES } from '../src/bundled-font-families.mjs'
import { assets } from '../build.mjs'
import { configureLocalFontFiles } from '../src/resources'
import { run, tempDir } from './helpers'

const before = process.env.GLADOFFICE_FONTS_DIR
beforeAll(() => {
  // the font core reads the folder from the process, not from run()'s env
  const fonts = tempDir()
  writeFileSync(join(fonts, 'manifest.json'), '{"families":{}}')
  process.env.GLADOFFICE_FONTS_DIR = fonts
})
afterAll(() => {
  if (before === undefined) delete process.env.GLADOFFICE_FONTS_DIR
  else process.env.GLADOFFICE_FONTS_DIR = before
})

describe('the fonts the npm package carries', () => {
  it('the package carries a face for every script of the UI languages except kana', () => {
    expect([...PDF_FALLBACK_FAMILIES].sort()).toEqual(
      [
        'heebo',
        'notonaskharabic',
        'notosansarabic',
        'notosansdevanagari',
        'notosanskr',
        'notosanssc',
        'notosansthai',
        'sourceserif4',
      ].sort(),
    )
    const paths = (assets() as string[][]).map(([, to]) => to)
    for (const slug of PDF_FALLBACK_FAMILIES) {
      expect(paths, slug).toContain(`pdf-fonts/${slug}/faces.json`)
      expect(paths, slug).toContain(`pdf-fonts/${slug}/OFL.txt`)
      expect(
        paths.some((to) => to.startsWith(`pdf-fonts/${slug}/`) && to.endsWith('.woff2')),
        slug,
      ).toBe(true)
    }
    // Japanese forms and Noto Serif SC stay in the hosted pack (owner decision, 2026-12-12)
    expect(paths.some((to) => /^pdf-fonts\/(notosansjp|notoserifsc)\//.test(to))).toBe(false)
  })

  it('the font core loads Korean, Hindi and Thai faces without the hosted fonts', async () => {
    // the way the headless text and the PDF exports ask for a fallback family's face
    configureLocalFontFiles()
    const [{ sfntBytes }, { loadFontkit }] = await Promise.all([
      import('@gladoffice/fonts'),
      import('@gladoffice/pdf-text/faces'),
    ])
    const fontkit = (await loadFontkit()) as unknown as {
      create(b: Uint8Array): { hasGlyphForCodePoint(cp: number): boolean }
    }
    for (const [family, text] of [
      ['Noto Sans KR', '한국어 노래'],
      ['Noto Sans Devanagari', 'नमस्ते'],
      ['Noto Sans Thai', 'สวัสดี'],
      ['Noto Naskh Arabic', 'مرحبا'],
    ] as const) {
      const got = await sfntBytes(family, 400, text)
      expect(got.ok && got.faces.length, family).toBeTruthy()
      if (!got.ok) continue
      const fonts = got.faces.map((face) => fontkit.create(face.bytes))
      for (const ch of text.replace(/\s/g, ''))
        expect(
          fonts.some((font) => font.hasGlyphForCodePoint(ch.codePointAt(0)!)),
          `${family} ${ch}`,
        ).toBe(true)
    }
  })

  it('a score PDF draws Korean and Thai lyrics without the hosted fonts', async () => {
    const dir = tempDir()
    const doc = newScore('Scripts')
    for (const bar of doc.sections[0]!.bars)
      bar.notes.melody = [0, 1, 2, 3].map(() => ({ pitch: 67, dur: { base: 4 as const } }))
    const words = ['노래', '한국', 'เพลง', 'สวัสดี']
    const sung = doc.sections[0]!.bars.flatMap((b) => b.notes.melody!)
    words.forEach((text, i) => (sung[i]!.lyric = [{ text, version: 'und' }]))
    doc.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
    writeFileSync(join(dir, 'scripts.gladmusic'), serializeText(doc))
    // a character no carried face draws is refused, so success means each script had one
    const pdf = await run(
      ['music', 'render', 'scripts.gladmusic', '--out', 'scripts.pdf', '--json'],
      {
        cwd: dir,
        env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      },
    )
    expect(pdf.code, pdf.stdout).toBe(0)
    const { pdfToText } = await import('@gladoffice/file-parse')
    const text = await pdfToText(new Uint8Array(readFileSync(join(dir, 'scripts.pdf'))))
    for (const word of ['노래', '한국', 'เพลง']) expect(text).toContain(word)
  }, 120_000)

  it('a score PDF refuses Hindi lyrics the shaper cannot lay out', async () => {
    const dir = tempDir()
    const doc = newScore('Hindi')
    for (const bar of doc.sections[0]!.bars)
      bar.notes.melody = [0, 1, 2, 3].map(() => ({ pitch: 67, dur: { base: 4 as const } }))
    doc.sections[0]!.bars[0]!.notes.melody![0]!.lyric = [{ text: 'नमस्ते', version: 'und' }]
    doc.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
    writeFileSync(join(dir, 'hindi.gladmusic'), serializeText(doc))
    const pdf = await run(['music', 'render', 'hindi.gladmusic', '--out', 'hindi.pdf', '--json'], {
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    })
    expect(pdf.code, pdf.stdout).toBe(1)
    expect(JSON.parse(pdf.stdout).code).toBe('unsupported')
    expect(JSON.parse(pdf.stdout).message).toContain('न')
  }, 120_000)
})
