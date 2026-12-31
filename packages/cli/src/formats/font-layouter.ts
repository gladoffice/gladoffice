// SPDX-License-Identifier: Apache-2.0
/**
 * The CLI's text measure for the design critic (docs/spec/agent-editors.md, Design critic):
 * each character's advance from the GladOffice font file that draws it (the run's font
 * stack in order, the face of its weight and style whose `unicode-range` slice holds the
 * character), else the per-script estimate. The per-script estimate alone measured glyphs
 * wider than real fonts and made about 40 % of the CLI's crossing warnings false.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  advanceLayouter,
  estimateLayouter,
  type TextLayouter,
} from '@gladoffice/artboard/agent/critic'
import { fontWidth } from '@gladoffice/artboard/keep/fit'
import { drawnWidth } from '@gladoffice/fonts/drawn-width'
import type { HostedFace, HostedFaces, HostedFamily } from '@gladoffice/fonts/hosted'
import { hostedFontsDir } from '../resources'
import { woff2ToSfntWith } from '@gladoffice/fonts/woff2'
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { parseRanges } from './design-fonts'

interface Glyphs {
  unitsPerEm: number
  hasGlyphForCodePoint(cp: number): boolean
  glyphForCodePoint(cp: number): { id: number; advanceWidth: number }
  getGlyph(id: number): { advanceWidth: number }
  getVariation?(settings: Record<string, number>): Glyphs
  variationAxes?: Record<string, unknown>
}

/** A face's file, and its instance at the run's weight and width for a variable face. */
interface Face {
  font: Glyphs
  instance: Glyphs
}

interface Style {
  italic: boolean
  weight: number
  /** percent */
  width: number
}

/** `[italic] <weight> [<width>] <size>px <family>, <family>…` as `cssFont` writes it. */
function parseFont(font: string): Style & { families: string[] } {
  const m = /^(italic )?(\d+) (?:[a-z-]+ )?[\d.]+px (.*)$/.exec(font)
  if (!m) return { italic: false, weight: 400, width: 100, families: [] }
  const families = m[3]!.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, ''))
  return { italic: !!m[1], weight: Number(m[2]), width: fontWidth(font), families }
}

/**
 * A layouter measuring with the GladOffice fonts in `dir` (the checkout's
 * `packages/fonts/hosted`); the estimate layouter's advances where a font is not there.
 */
export async function fontLayouter(dir: string): Promise<TextLayouter> {
  const fontkit = (await loadFontkit()) as unknown as { create(bytes: Uint8Array): Glyphs }
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    families: Record<string, HostedFamily>
  }
  const facesOf = new Map<string, (HostedFace & { cover?: [number, number][] })[] | null>()
  const fonts = new Map<string, Face | null>()
  const advances = new Map<string, number | undefined>()

  const faces = (family: string) => {
    if (!facesOf.has(family)) {
      const info = manifest.families[family]
      const path = info && join(dir, info.slug, 'faces.json')
      if (!path || !existsSync(path)) facesOf.set(family, null)
      else {
        const all = JSON.parse(readFileSync(path, 'utf8')) as HostedFaces
        const ranges = all.ranges.map(parseRanges)
        facesOf.set(
          family,
          all.faces.map((f) => ({ ...f, ...(f.r === undefined ? {} : { cover: ranges[f.r] }) })),
        )
      }
    }
    return facesOf.get(family)
  }
  const fontOf = (family: string, face: HostedFace, style: Style) => {
    const weight = Math.min(face.weight[1], Math.max(face.weight[0], style.weight))
    const width = drawnWidth(face.stretch, style.width)
    const key = `${family}|${face.file}|${weight}|${width}`
    if (!fonts.has(key)) {
      let loaded: Face | null
      try {
        const slug = manifest.families[family]!.slug
        const bytes = readFileSync(join(dir, slug, face.file))
        let font = fontkit.create(bytes)
        // a variable face at the run's weight and width: fontkit varies a TrueType file, not a WOFF2 one
        // (its cmap stays on the default instance)
        let instance = font
        const axes = {
          ...(face.weight[0] !== face.weight[1] && !!font.variationAxes?.wght && { wght: weight }),
          ...(face.stretch && { wdth: width }),
        }
        if (Object.keys(axes).length && font.getVariation) {
          font = fontkit.create(Buffer.from(woff2ToSfntWith(fontkit, bytes)))
          instance = font.getVariation!(axes)
        }
        loaded = { font, instance }
      } catch {
        loaded = null
      }
      fonts.set(key, loaded)
    }
    return fonts.get(key)
  }
  /** The advance in em of `cp` in `family`, or undefined when no file of it draws `cp`. */
  const emAdvance = (family: string, cp: number, style: Style) => {
    const { italic, weight } = style
    const list = faces(family)
    if (!list) return undefined
    const styled = list.filter((f) => !!f.italic === italic)
    const pool = styled.length ? styled : list
    // the face of the nearest weight the family has
    const distance = (f: HostedFace) =>
      weight < f.weight[0] ? f.weight[0] - weight : weight > f.weight[1] ? weight - f.weight[1] : 0
    const best = Math.min(...pool.map(distance))
    for (const face of pool) {
      if (distance(face) !== best) continue
      if (face.cover && !face.cover.some(([lo, hi]) => cp >= lo && cp <= hi)) continue
      const loaded = fontOf(family, face, style)
      if (!loaded || !loaded.font.hasGlyphForCodePoint(cp)) continue
      try {
        const id = loaded.font.glyphForCodePoint(cp).id
        return loaded.instance.getGlyph(id).advanceWidth / loaded.font.unitsPerEm
      } catch {
        return loaded.font.glyphForCodePoint(cp).advanceWidth / loaded.font.unitsPerEm
      }
    }
    return undefined
  }
  return advanceLayouter((ch, font, size) => {
    const key = `${font.replace(/ [\d.]+px /, ' ')}|${ch}`
    if (!advances.has(key)) {
      const { families, ...style } = parseFont(font)
      const cp = ch.codePointAt(0)!
      let em: number | undefined
      for (const family of families) {
        em = emAdvance(family, cp, style)
        if (em !== undefined) break
      }
      advances.set(key, em)
    }
    const em = advances.get(key)
    return em === undefined ? undefined : em * size
  })
}

/** The CLI's layouter: the GladOffice fonts' advances where the files are here, else the estimate. */
export async function cliLayouter(env: NodeJS.ProcessEnv = process.env): Promise<TextLayouter> {
  const dir = hostedFontsDir(env)
  return dir ? fontLayouter(dir) : estimateLayouter
}
