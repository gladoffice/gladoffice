// SPDX-License-Identifier: Apache-2.0
/**
 * The image editor's text op without the app (docs/spec/image-editor.md, AI → CLI and MCP,
 * Text without the app): the editor lays the text out and writes it as an SVG
 * (`@gladoffice/image-editor/text/svg`); resvg's WebAssembly build draws it here in
 * GladOffice fonts only, never the system's.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOSTED } from '@gladoffice/fonts/hosted'
import type { PictureDoc } from '@gladoffice/image-editor/doc'
import {
  commitSvgText,
  runsOf,
  type Affine,
  type Measure,
  type TextSpec,
} from '@gladoffice/image-editor/text/svg'
import { OpError, type OpFailure, type OpFailureReason } from '@gladoffice/platform/op-catalog'
import {
  configureLocalFontFiles,
  hostedFontsDir,
  pdfFallbackFontsDir,
  resvgWasmPath,
} from '../resources'

/** the GladOffice family a generic family draws in */
const GENERIC: Record<string, string> = {
  'sans-serif': 'Noto Sans',
  'system-ui': 'Noto Sans',
  serif: 'Source Serif 4',
}

/** the scripts rustybuzz shapes with rules of their own (reordering, clusters), left to right */
const SHAPED = [
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Thai',
  'Lao',
  'Tibetan',
  'Myanmar',
  'Khmer',
].map((s) => new RegExp(`\\p{Script=${s}}`, 'u'))

// Unicode 15.1's clusters keep a conjunct (क्ष) whole, but not across a virama in every script
// (Tamil க்ஷ): a cluster after one goes with it
const CLUSTERS = new Intl.Segmenter('und', { granularity: 'grapheme' })
const VIRAMA = /[्্੍્୍்్್്්྄္្]$/u

const RTL_NAMES = ['Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Nko', 'Adlam'].map(
  (s) => `\\p{Script=${s}}`,
)
const RTL_SCRIPTS = RTL_NAMES.map((s) => new RegExp(s, 'u'))
const RTL = `[${RTL_NAMES.join('')}]`
const RTL_LETTER = new RegExp(RTL, 'u')
// a letter of no script (Arabic's tatweel) takes its neighbours' direction
const LTR = `(?:(?!${RTL})(?!\\p{Script=Common})\\p{L})`
/** a right-to-left stretch: from a right-to-left letter to the last one, digit or mark before a left-to-right letter */
const RIGHT_TO_LEFT = new RegExp(`${RTL}(?:(?:(?!${LTR})[^])*(?:${RTL}|\\p{Nd}|\\p{M}))?`, 'gu')

interface Font {
  unitsPerEm: number
  ascent: number
  descent: number
  hasGlyphForCodePoint(cp: number): boolean
  layout(text: string): { advanceWidth: number }
}
interface Face {
  bytes: Uint8Array
  font: Font
}

let wasm: Promise<typeof import('@resvg/resvg-wasm')> | undefined
const resvg = () =>
  (wasm ??= import('@resvg/resvg-wasm').then(async (m) => {
    await m.initWasm(readFileSync(resvgWasmPath()))
    return m
  }))

// The PDF editor's static Noto Sans Regular, behind Noto Sans in every stack: it has
// characters the hosted slices lack (U+2082, Kazakh Қ), and draws when they cannot be read.
// Its name is "Noto Sans" inside, so resvg finds it by that family.
const PACKAGED_NOTO = '\u0000package Noto Sans Regular'

/** a family's face at a weight and style, cut to `text` (one face of its slices), or null when it is not here */
async function faceOf(family: string, bold: boolean, italic: boolean, text: string) {
  configureLocalFontFiles()
  const [{ sfntBytes }, { mergeSlices }, { loadFontkit }] = await Promise.all([
    import('@gladoffice/fonts'),
    import('@gladoffice/fonts/embed'),
    import('@gladoffice/pdf-text/faces'),
  ])
  let bytes: Uint8Array | null = null
  if (family === PACKAGED_NOTO)
    bytes = new Uint8Array(readFileSync(join(pdfFallbackFontsDir(), 'NotoSans-Regular.ttf')))
  else {
    // the space too: its slice gives the face's metrics when the text is all fallback; and
    // the parts the shaper splits a two-part vowel sign into (கொ is ெ and ா, Thai ำ is ํ
    // and า), or it found neither in the cut face and drew a broken syllable
    const got = await sfntBytes(family, bold ? 700 : 400, `${text} ${text.normalize('NFKD')}`, {
      italic,
    })
    // the merged face shapes with its first slice's tables: a script with rules of its own
    // first, or "A क्षि" in Noto Sans Devanagari drew the conjunct with the Latin slice's,
    // and "Hi مرحبا" its Arabic unjoined
    const shaped = (f: { text: string }) => [...SHAPED, RTL_LETTER].some((re) => re.test(f.text))
    const slices = got.ok ? [...got.faces].sort((a, b) => +shaped(b) - +shaped(a)) : []
    if (slices.length) bytes = mergeSlices(slices.map((f) => f.bytes))
  }
  if (!bytes) return null
  const fontkit = (await loadFontkit()) as unknown as { create(b: Uint8Array): Font }
  return { bytes, font: fontkit.create(bytes) } satisfies Face
}

const notHere = (font: string) =>
  new OpError(
    `font "${font}" is not a GladOffice font here: the text op draws only in GladOffice fonts, never the system's; use sans-serif, serif or a GladOffice family${hostedFontsDir() ? '' : ' (set GLADOFFICE_FONTS_DIR to the GladOffice fonts for more than the ones the package carries)'}`,
  )

// `unavailable` with the live route, as the ops refused by name (commands/image-run.ts); the
// engine's failure carries these fields through to the CLI's (op-errors.ts, opFailure)
const appOnly = (why: string) =>
  new OpError(
    `${why}; with the picture open in a GladOffice Image tab, connect it with live_connect and run the op there with live_tab_execute (tool image_apply)`,
    'unavailable' as OpFailureReason,
    { needs: 'app', run_in: 'live_tab_execute' } as Partial<OpFailure>,
  )

/** `ApplyEnv.text` on the command line: the text drawn by resvg into a new text layer */
export async function headlessText(
  doc: PictureDoc,
  spec: TextSpec,
  transform?: Affine,
): Promise<void> {
  if (spec.box.extra.vertical === true) throw appOnly('vertical text is drawn by the app')
  // a stretch is one text in the face of its first letter: resvg drew the other script's
  // letters of "אב مرحبا" in none
  for (const { text } of runsOf(spec))
    for (const [stretch] of text.matchAll(RIGHT_TO_LEFT))
      if (RTL_SCRIPTS.filter((re) => re.test(stretch)).length > 1)
        throw appOnly('text mixing two right-to-left scripts is drawn by the app')
  const { fallbackFamilies } = await import('@gladoffice/fonts/fallback')
  const own = (font: string) => GENERIC[font.trim().toLowerCase()] ?? font.trim()
  // each font's families: its own, then the GladOffice fallbacks for the scripts it lacks
  const stacks = new Map<string, string[]>()
  const wanted = new Map<string, { family: string; bold: boolean; italic: boolean; text: string }>()
  for (const { text, style } of runsOf(spec)) {
    const stack = [own(style.font), ...fallbackFamilies(own(style.font), text)].flatMap((f) =>
      f === 'Noto Sans' ? [f, PACKAGED_NOTO] : [f],
    )
    stacks.set(style.font, [...new Set([...(stacks.get(style.font) ?? []), ...stack])])
    for (const family of stack) {
      const key = `${family}|${style.bold}|${style.italic}`
      const entry = wanted.get(key)
      if (entry) entry.text += text
      else wanted.set(key, { family, bold: style.bold, italic: style.italic, text })
    }
  }
  const primaries = new Set([...stacks.keys()].map(own))
  const faces = new Map<string, Face>()
  for (const [key, { family, bold, italic, text }] of wanted) {
    const face = await faceOf(family, bold, italic, text)
    if (face) faces.set(key, face)
    else if (primaries.has(family) && family !== 'Noto Sans') throw notHere(family)
  }
  const stackOf = (style: { font: string; bold: boolean; italic: boolean }) =>
    (stacks.get(style.font) ?? []).flatMap((family) => {
      const face = faces.get(`${family}|${style.bold}|${style.italic}`)
      return face ? [{ ...face, family }] : []
    })
  // the text in runs of one face, cut also where a script of `SHAPED` starts or ends (resvg
  // shapes a text in its first letter's script and falls back to other fonts in it), and
  // in such a script at each cluster (resvg moved the cluster after one with a spacing vowel
  // sign such as ा back by that sign's advance): each character in the first face that has
  // it, a mark or joiner in its base's, as a browser keeps a cluster in one font
  const byFace = (text: string, style: { font: string; bold: boolean; italic: boolean }) => {
    const stack = stackOf(style)
    const runs: { text: string; face: (typeof stack)[number]; script: number }[] = []
    for (const ch of text) {
      const last = runs.at(-1)
      const joins = last && /[\p{M}\p{Default_Ignorable_Code_Point}]/u.test(ch)
      const face = joins
        ? last.face
        : (stack.find((f) => f.font.hasGlyphForCodePoint(ch.codePointAt(0)!)) ?? stack[0]!)
      const script =
        joins || /\p{Script=Common}/u.test(ch)
          ? (last?.script ?? -1)
          : SHAPED.findIndex((re) => re.test(ch))
      if (last?.face === face && last.script === script) last.text += ch
      else runs.push({ text: ch, face, script })
    }
    return runs.flatMap((run) =>
      run.script < 0
        ? [run]
        : [...CLUSTERS.segment(run.text)].reduce<(typeof run)[]>((out, { segment }) => {
            const last = out.at(-1)
            if (last && VIRAMA.test(last.text)) last.text += segment
            else out.push({ ...run, text: segment })
            return out
          }, []),
    )
  }
  const named = (text: string, face: { family: string }) => ({
    text,
    family: face.family === PACKAGED_NOTO ? 'Noto Sans' : face.family,
  })
  // resvg draws nothing for a character no face has (an emoji: no GladOffice font has one)
  const missing = new Set<string>()
  for (const { text, style } of runsOf(spec)) {
    const stack = stackOf(style)
    for (const ch of text)
      if (
        !/[\s\p{Default_Ignorable_Code_Point}]/u.test(ch) &&
        !stack.some((f) => f.font.hasGlyphForCodePoint(ch.codePointAt(0)!))
      )
        missing.add(ch)
  }
  if (missing.size)
    throw appOnly(
      `no GladOffice font here has ${[...missing]
        .map(
          (ch) => `"${ch}" (U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`,
        )
        .join(', ')}; the app draws it in a device font`,
    )
  const measure: Measure = (text, style) => {
    const primary = stackOf(style)[0]!
    let width = 0
    for (const { text: piece, face } of byFace(text, style))
      width += (face.font.layout(piece).advanceWidth / face.font.unitsPerEm) * style.size
    const em = style.size / primary.font.unitsPerEm
    return { width, ascent: primary.font.ascent * em, descent: -primary.font.descent * em }
  }
  const { Resvg } = await resvg()
  await commitSvgText(
    doc,
    spec,
    {
      families: (font) => (stacks.get(font) ?? [own(font)]).filter((f) => f !== PACKAGED_NOTO),
      // a right-to-left stretch stays one run, which resvg orders and shapes in its script; the
      // stretches keep their order, as in a left-to-right line
      faces: (text, style) => {
        const runs = (part: string) => byFace(part, style).map((r) => named(r.text, r.face))
        const out: { text: string; family: string }[] = []
        let at = 0
        for (const { 0: stretch, index } of text.matchAll(RIGHT_TO_LEFT)) {
          out.push(...runs(text.slice(at, index)), named(stretch, byFace(stretch, style)[0]!.face))
          at = index + stretch.length
        }
        return [...out, ...runs(text.slice(at))]
      },
      slanted: (font) => !HOSTED[own(font)]?.italic,
      measure,
      raster: async (svg, width, height) => {
        const r = new Resvg(svg, {
          font: {
            fontBuffers: [...faces.values()].map((f) => f.bytes),
            defaultFontFamily: 'Noto Sans',
          },
        })
        const image = r.render()
        const data = new Uint8ClampedArray(image.pixels)
        image.free()
        r.free()
        // resvg's pixels are premultiplied; a layer's, as a canvas's getImageData, are not
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3]!
          if (a && a < 255) for (let k = i; k < i + 3; k++) data[k] = (data[k]! * 255) / a
        }
        return { width, height, data }
      },
    },
    transform,
  )
}
