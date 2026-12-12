// SPDX-License-Identifier: Apache-2.0
// The image editor's text op without the app (docs/spec/image-editor.md, AI → CLI and MCP,
// Text without the app): laid out by the editor, drawn by resvg in GladOffice fonts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it, onTestFinished } from 'vitest'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

/** a white `w` × `h` PNG */
function white(dir: string, w = 240, h = 120): string {
  const p = new PNG({ width: w, height: h })
  p.data.fill(255)
  const path = join(dir, 'white.png')
  writeFileSync(path, PNG.sync.write(p))
  return path
}

async function apply(dir: string, ops: unknown[], out = 'out.png') {
  const path = white(dir)
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const r = await run(
    ['image', 'apply', path, '--ops', join(dir, 'ops.json'), '--out', join(dir, out), '--json'],
    { cwd: dir, env },
  )
  return r
}

/** an empty fonts folder for this test: only the faces the npm package carries */
function withoutHostedFonts() {
  const fonts = tempDir()
  writeFileSync(join(fonts, 'manifest.json'), '{"families":{}}')
  // the font core reads the folder from the process, not from run()'s env
  const before = process.env.GLADOFFICE_FONTS_DIR
  process.env.GLADOFFICE_FONTS_DIR = fonts
  onTestFinished(() => {
    if (before === undefined) delete process.env.GLADOFFICE_FONTS_DIR
    else process.env.GLADOFFICE_FONTS_DIR = before
  })
}

/** the pixels of `box` [x0, y0, x1, y1] that are near `rgb`, and those that are not white */
function count(path: string, box: number[], rgb: number[]) {
  const p = PNG.sync.read(readFileSync(path))
  let near = 0
  let inked = 0
  for (let y = box[1]!; y < box[3]!; y++)
    for (let x = box[0]!; x < box[2]!; x++) {
      const i = (y * p.width + x) * 4
      const px = [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!]
      if (px.some((v) => v < 250)) inked++
      if (px.every((v, k) => Math.abs(v - rgb[k]!) < 40)) near++
    }
  return { near, inked }
}

/** the black text's inked pixels, counted from its last inked column, and its inked width */
async function ink(text: string, font?: string) {
  const dir = tempDir()
  const r = await apply(dir, [
    { op: 'text', text, x: 10, y: 20, size: 48, color: '#000000', ...(font && { font }) },
  ])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const p = PNG.sync.read(readFileSync(join(dir, 'out.png')))
  const dark = (x: number, y: number) => p.data[(y * p.width + x) * 4]! < 128
  let left = p.width
  let right = 0
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      if (dark(x, y)) [left, right] = [Math.min(left, x), Math.max(right, x)]
  const pixels = new Set<string>()
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x <= right; x++) if (dark(x, y)) pixels.add(`${right - x},${y}`)
  return Object.assign(pixels, { width: right - left + 1 })
}

/** the share of `a`'s inked pixels `b` lacks, within a column (antialiasing) */
function apart(a: Set<string>, b: Set<string>) {
  const off = [...a].filter((k) => {
    const [x, y] = k.split(',').map(Number)
    return ![-1, 0, 1].some((d) => b.has(`${x! + d},${y}`))
  })
  return off.length / a.size
}

/** the blank columns inside the ink */
function gaps(pixels: Set<string> & { width: number }) {
  const columns = new Set([...pixels].map((k) => k.split(',')[0]))
  return pixels.width - columns.size
}

describe('image apply text without the app', () => {
  it('image apply draws a text layer headless', async () => {
    const dir = tempDir()
    const r = await apply(dir, [
      { op: 'text', text: 'Hello', x: 20, y: 20, size: 40, color: '#ff0000', bold: true },
    ])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const out = join(dir, 'out.png')
    // the lettering sits in its line box below and right of (20, 20), red
    const inside = count(out, [20, 20, 160, 75], [255, 0, 0])
    expect(inside.near).toBeGreaterThan(300)
    // nothing above the box or left of it
    expect(count(out, [0, 0, 240, 18], [255, 0, 0]).inked).toBe(0)
    expect(count(out, [0, 0, 18, 120], [255, 0, 0]).inked).toBe(0)
  }, 60_000)

  it('image apply draws bold sans-serif bold without the hosted fonts', async () => {
    withoutHostedFonts()
    const inked: number[] = []
    for (const bold of [false, true]) {
      const dir = tempDir()
      const r = await apply(dir, [
        { op: 'text', text: 'Hello', x: 20, y: 20, size: 40, font: 'sans-serif', bold },
      ])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      inked.push(count(join(dir, 'out.png'), [0, 0, 240, 120], [0, 0, 0]).inked)
    }
    expect(inked[1]!).toBeGreaterThan(inked[0]! * 1.25)
  }, 60_000)

  it('image apply draws the package Noto Sans Regular characters without the hosted fonts', async () => {
    withoutHostedFonts()
    // U+2082 and Kazakh Қ, қ: in NotoSans-Regular.ttf, not in the hosted slices; a
    // character no face has is refused, so success means a face drew each
    for (const bold of [false, true])
      for (const text of ['H₂O', 'Қазақ', '₂', 'Қ']) {
        const dir = tempDir()
        const r = await apply(dir, [{ op: 'text', text, x: 10, y: 20, size: 30, bold }])
        expect(r.code, r.stdout + r.stderr).toBe(0)
        // and resvg drew it
        expect(
          count(join(dir, 'out.png'), [0, 0, 240, 120], [0, 0, 0]).inked,
          text,
        ).toBeGreaterThan(20)
      }
  }, 60_000)

  it('image apply draws CJK text headless', async () => {
    const dir = tempDir()
    const r = await apply(dir, [
      { op: 'text', text: '你好世界', x: 10, y: 30, size: 40, color: '#0000ff' },
    ])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    // four ideographs about a size wide each: ink across most of the 160 px run
    const out = join(dir, 'out.png')
    for (const left of [10, 50, 90, 130])
      expect(count(out, [left, 30, left + 40, 85], [0, 0, 255]).near, `at ${left}`).toBeGreaterThan(
        60,
      )
  }, 60_000)

  it('image apply measures Devanagari text with the Indic shaper headless', async () => {
    const dir = tempDir()
    const r = await apply(dir, [
      { op: 'text', text: 'नमस्ते दुनिया', x: 10, y: 30, size: 28, color: '#0000ff' },
    ])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(count(join(dir, 'out.png'), [10, 30, 230, 90], [0, 0, 255]).near).toBeGreaterThan(200)
  }, 60_000)

  it('image apply draws a pre-base vowel sign before its consonant headless', async () => {
    // after another word, resvg shaped the syllable in that word's script, its vowel sign after
    // the consonant: the syllable must draw alike alone and after "A "
    for (const [syllable, font] of [
      ['कि', undefined],
      // a conjunct in a family whose Latin is another slice of it
      ['क्षि', 'Noto Sans Devanagari'],
      ['কি', 'Noto Sans Bengali'],
      ['கெ', 'Noto Sans Tamil'],
    ] as const) {
      const alone = await ink(syllable, font)
      const after = await ink(`A ${syllable}`, font)
      expect(apart(alone, after), syllable).toBeLessThan(0.05)
    }
  }, 60_000)

  it('image apply draws a two-part vowel sign around its consonant headless', async () => {
    // the face cut to கொ lacked ெ and ா, which the shaper splits it into: a dotted circle
    // stood beside a broken syllable; it must draw as its parts written out (Thai ำ is a
    // compatibility decomposition, ํ and า)
    for (const [syllable, font] of [
      ['கொ', 'Noto Sans Tamil'],
      ['কো', 'Noto Sans Bengali'],
      ['กำ', undefined],
    ] as const) {
      const whole = await ink(syllable, font)
      const parts = await ink(syllable.normalize('NFKD'), font)
      expect(apart(parts, whole), syllable).toBeLessThan(0.05)
    }
  }, 60_000)

  it('image apply places a syllable after a spacing vowel sign headless', async () => {
    // resvg moved the cluster after one with a spacing vowel sign (ा, ா, া) back by that
    // sign's advance, over it: the syllable twice is about twice as wide
    for (const [syllable, font] of [
      ['का', undefined],
      ['கா', 'Noto Sans Tamil'],
      ['কা', 'Noto Sans Bengali'],
    ] as const) {
      const once = (await ink(syllable, font)).width
      const twice = (await ink(syllable.repeat(2), font)).width
      expect(twice / once, syllable).toBeGreaterThan(1.85)
    }
  }, 60_000)

  it('image apply keeps a conjunct across a virama in one run headless', async () => {
    // a cluster ends at a Tamil virama, but க்ஷ is one ligature: it draws narrower than
    // the two forms a zero width non-joiner keeps apart
    const conjunct = (await ink('க்ஷ', 'Noto Sans Tamil')).width
    const apartForms = (await ink('க்‌ஷ', 'Noto Sans Tamil')).width
    expect(conjunct / apartForms).toBeLessThan(0.9)
  }, 60_000)

  it('image apply joins Arabic after a Latin word headless', async () => {
    // the merged Arabic face took the Latin slice's tables, so the Arabic after "Hi " drew
    // unjoined: it must draw as it does alone, and with a tatweel (a letter of no script)
    // as one stretch, its letters joined without a gap
    const alone = await ink('مرحبا')
    const after = await ink('Hi مرحبا')
    expect(apart(alone, after)).toBeLessThan(0.05)
    expect(gaps(await ink('بـيـت'))).toBe(0)
  }, 60_000)

  it('image apply leaves text mixing two right-to-left scripts to the app', async () => {
    const dir = tempDir()
    const r = await apply(dir, [{ op: 'text', text: 'אב مرحبا', x: 10, y: 10, size: 24 }])
    expect(r.code).toBe(4)
    const failure = JSON.parse(r.stdout || r.stderr).detail.failures[0]
    expect(failure).toMatchObject({ code: 'unavailable', needs: 'app' })
    expect(failure.message).toMatch(/right-to-left scripts/)
  }, 60_000)

  it('image apply slants an italic fallback face that has no italics', async () => {
    // Alegreya has italics, its Devanagari fallback has none
    const png: Buffer[] = []
    for (const italic of [false, true]) {
      const dir = tempDir()
      const r = await apply(dir, [
        { op: 'text', text: 'कि', x: 10, y: 20, size: 48, font: 'Alegreya', italic },
      ])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      png.push(readFileSync(join(dir, 'out.png')))
    }
    expect(png[1]!.equals(png[0]!)).toBe(false)
  }, 60_000)

  it('image apply wraps paragraph text with the stroke and keeps it a text layer', async () => {
    const dir = tempDir()
    const r = await apply(
      dir,
      [
        {
          op: 'text',
          text: 'one two three',
          x: 10,
          y: 10,
          size: 24,
          width: 90,
          height: 100,
          color: '#000000',
          strokeWidth: 3,
          strokeColor: '#00ff00',
        },
      ],
      'out.psd',
    )
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const read = await run(['image', 'read', join(dir, 'out.psd'), '--part', 'layers', '--json'], {
      cwd: dir,
      env,
    })
    expect(read.json().detail.text).toMatch(/text/i)
    const png = await apply(
      dir,
      [
        {
          op: 'text',
          text: 'one two three',
          x: 10,
          y: 10,
          size: 24,
          width: 90,
          height: 100,
          color: '#000000',
          strokeWidth: 3,
          strokeColor: '#00ff00',
        },
      ],
      'wrapped.png',
    )
    expect(png.code).toBe(0)
    const out = join(dir, 'wrapped.png')
    // wrapped: a second line under the first, the stroke green around the letters
    expect(count(out, [10, 45, 110, 75], [0, 0, 0]).near).toBeGreaterThan(20)
    expect(count(out, [5, 5, 110, 75], [0, 255, 0]).near).toBeGreaterThan(20)
    expect(count(out, [110, 0, 240, 120], [0, 0, 0]).inked).toBe(0)
  }, 60_000)

  it('image apply rejects a text font that is not here', async () => {
    const dir = tempDir()
    const r = await apply(dir, [
      { op: 'text', text: 'Hi', x: 1, y: 1, size: 20, font: 'No Such Font Family' },
    ])
    expect(r.code).toBe(1)
    const failure = JSON.parse(r.stdout || r.stderr).detail.failures[0]
    expect(failure.message).toMatch(/No Such Font Family/)
    expect(failure.message).toMatch(/not a GladOffice font/)
  }, 60_000)

  it('image apply leaves vertical text to the app', async () => {
    const dir = tempDir()
    const r = await apply(dir, [
      { op: 'text', text: '縦書き', x: 100, y: 10, size: 24, vertical: true },
    ])
    expect(r.code).toBe(4)
    const error = JSON.parse(r.stdout || r.stderr)
    expect(error.detail.failures[0]).toMatchObject({
      index: 0,
      op: 'text',
      code: 'unavailable',
      needs: 'app',
      run_in: 'live_tab_execute',
    })
    expect(error.detail.failures[0].message).toMatch(/vertical text.*live_connect/)
  }, 60_000)

  it('image apply refuses characters no GladOffice font has', async () => {
    const dir = tempDir()
    const r = await apply(dir, [{ op: 'text', text: 'Hi 😊', x: 10, y: 10, size: 24 }])
    expect(r.code).toBe(4)
    const failure = JSON.parse(r.stdout || r.stderr).detail.failures[0]
    expect(failure).toMatchObject({
      op: 'text',
      code: 'unavailable',
      needs: 'app',
      run_in: 'live_tab_execute',
    })
    expect(failure.message).toMatch(/"😊" \(U\+1F60A\)/)
    expect(failure.message).not.toMatch(/"H"|"i"/)
    expect(failure.message).toMatch(/live_tab_execute/)
  }, 60_000)
})
