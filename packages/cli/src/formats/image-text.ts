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

interface Font {
  unitsPerEm: number
  ascent: number
  descent: number
  hasGlyphForCodePoint(cp: number): boolean
  layout(text: string): { advanceWidth: number }
  glyphForCodePoint(cp: number): { advanceWidth: number }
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

/** a family's face at a weight and style, cut to `text` (one face of its slices), or null when it is not here */
async function faceOf(family: string, bold: boolean, italic: boolean, text: string) {
  configureLocalFontFiles()
  const [{ sfntBytes }, { mergeSlices }, { loadFontkit }] = await Promise.all([
    import('@gladoffice/fonts'),
    import('@gladoffice/fonts/embed'),
    import('@gladoffice/pdf-text/faces'),
  ])
  // the space too: its slice gives the face's metrics when the text is all fallback
  const got = await sfntBytes(family, bold ? 700 : 400, `${text} `, { italic })
  let bytes = got.ok && got.faces.length ? mergeSlices(got.faces.map((f) => f.bytes)) : null
  // the package's own Noto Sans Regular where the hosted fonts are not installed
  if (!bytes && family === 'Noto Sans')
    bytes = new Uint8Array(readFileSync(join(pdfFallbackFontsDir(), 'NotoSans-Regular.ttf')))
  if (!bytes) return null
  const fontkit = (await loadFontkit()) as unknown as { create(b: Uint8Array): Font }
  return { bytes, font: fontkit.create(bytes) } satisfies Face
}

/** a piece's advance in font units, shaped; fontkit's Indic shaper throws in Node (it needs regeneratorRuntime), so there the glyphs' own advances */
function advance(font: Font, text: string): number {
  try {
    return font.layout(text).advanceWidth
  } catch {
    let sum = 0
    for (const ch of text) sum += font.glyphForCodePoint(ch.codePointAt(0)!).advanceWidth
    return sum
  }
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
export async function headlessText(doc: PictureDoc, spec: TextSpec): Promise<void> {
  if (spec.box.extra.vertical === true) throw appOnly('vertical text is drawn by the app')
  const { fallbackFamilies } = await import('@gladoffice/fonts/fallback')
  const own = (font: string) => GENERIC[font.trim().toLowerCase()] ?? font.trim()
  // each font's families: its own, then the GladOffice fallbacks for the scripts it lacks
  const stacks = new Map<string, string[]>()
  const wanted = new Map<string, { family: string; bold: boolean; italic: boolean; text: string }>()
  for (const { text, style } of runsOf(spec)) {
    const stack = [own(style.font), ...fallbackFamilies(own(style.font), text)]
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
    else if (primaries.has(family)) throw notHere(family)
  }
  const stackOf = (style: { font: string; bold: boolean; italic: boolean }) =>
    (stacks.get(style.font) ?? []).flatMap((family) => {
      const face = faces.get(`${family}|${style.bold}|${style.italic}`)
      return face ? [face] : []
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
    const stack = stackOf(style)
    const primary = stack[0]!
    let width = 0
    let piece = ''
    let at = primary
    const flush = () => {
      if (piece) width += (advance(at.font, piece) / at.font.unitsPerEm) * style.size
      piece = ''
    }
    for (const ch of text) {
      const face = stack.find((f) => f.font.hasGlyphForCodePoint(ch.codePointAt(0)!)) ?? primary
      if (face !== at) flush()
      at = face
      piece += ch
    }
    flush()
    const em = style.size / primary.font.unitsPerEm
    return { width, ascent: primary.font.ascent * em, descent: -primary.font.descent * em }
  }
  const { Resvg } = await resvg()
  await commitSvgText(doc, spec, {
    families: (font) => stacks.get(font) ?? [own(font)],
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
  })
}
