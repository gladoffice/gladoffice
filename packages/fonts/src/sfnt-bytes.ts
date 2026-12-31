// SPDX-License-Identifier: Apache-2.0
import type { Subsetter } from '@gladoffice/pdf-text/subset'
import { fetchLive } from '@gladoffice/platform/fetch-live'
import { deviceFaceFile } from './device-faces'
import { drawnWidth } from './drawn-width.mjs'
import { HOSTED, type HostedFace, type HostedFaces } from './hosted'
import { facesForWeight, familyFaces, inRange } from './loader'
import { faceCharacters, forbidsEmbedding } from './sfnt'
import { woff2ToSfnt } from './woff2'

/**
 * The font bytes a PDF writer embeds (docs/spec/fonts.md, The package): TrueType or
 * OpenType subsets of the face the page drew, never a whole font file.
 */

/** Why a family gives no bytes: its license forbids embedding, or none can be read. */
export type SfntRefusal = 'restricted-license' | 'unavailable'

/** One embeddable face: a subset sfnt and the characters of the request it draws. */
export interface SfntFace {
  bytes: Uint8Array
  text: string
}

export type SfntResult = { ok: true; faces: SfntFace[] } | { ok: false; reason: SfntRefusal }

/**
 * The instance of the text beyond its weight (docs/spec/fonts.md, Italics and variable
 * axes): italic picks a family's italic faces, `stretch` (percent) pins `wdth` within the
 * face's range, `variation` pins other axes by tag.
 */
export interface SfntStyle {
  italic?: boolean
  stretch?: number
  variation?: Record<string, number>
}

let subsetting: Promise<Subsetter> | undefined
/**
 * The subsetter and its WASM load on the first embedded face, not with the editor that
 * imports this package (docs/spec/quality.md, Budgets: request counts).
 */
export const subset: Subsetter = {
  async subset(font, text, options) {
    subsetting ??= import('@gladoffice/pdf-text/subset').then(
      ({ fetchSubsetWasm, subsetter }) => subsetter(fetchSubsetWasm),
      (error: unknown) => {
        subsetting = undefined
        throw error
      },
    )
    return (await subsetting).subset(font, text, options)
  },
}

async function fetchBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetchLive(url)
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

/**
 * The characters of `text` by the hosted file that draws each: the last of `faces` whose
 * unicode-range covers it, as the browser picks (characters no file covers are left out).
 */
export function sliceText(
  list: HostedFaces,
  faces: readonly HostedFace[],
  text: string,
): Map<HostedFace, string> {
  const covers = faces.map((f) => (f.r === undefined ? () => true : inRange(list.ranges[f.r]!)))
  const textOf = new Map<HostedFace, string>()
  for (const char of text) {
    let at = covers.length - 1
    while (at >= 0 && !covers[at]!(char.codePointAt(0)!)) at--
    if (at >= 0) textOf.set(faces[at]!, (textOf.get(faces[at]!) ?? '') + char)
  }
  // a joiner shapes the letters beside it, so every other file that draws some of the text
  // needs it too
  for (const joiner of new Set(text.match(/[\u200c\u200d]/g)))
    for (const [face, chars] of textOf)
      if (!chars.includes(joiner) && covers[faces.indexOf(face)]!(joiner.codePointAt(0)!))
        textOf.set(face, chars + joiner)
  return textOf
}

/** A hosted file as sfnt bytes (WOFF2 decoded), or null when it cannot be fetched. */
export async function hostedFile(family: string, face: HostedFace): Promise<Uint8Array | null> {
  const { fontFileUrl } = await import('./urls')
  const woff2 = await fetchBytes(fontFileUrl(HOSTED[family]!.slug, face.file))
  return woff2 && (await woff2ToSfnt(woff2))
}

/** The axes a hosted file is pinned to besides `wght`: CSS clamps font-stretch to its range. */
export function pinnedAxes(face: HostedFace, style: SfntStyle = {}): Record<string, number> {
  const axes: Record<string, number> = { ...style.variation }
  if (face.stretch) axes.wdth = drawnWidth(face.stretch, style.stretch)
  return axes
}

/**
 * A GladOffice family: its files are cut by unicode-range, so each file the text touches
 * gives one subset (the PDF writer embeds each; font embedding merges them, `mergeSlices`).
 */
async function gladofficeFaces(
  family: string,
  weight: number,
  text: string,
  style: SfntStyle,
): Promise<SfntResult> {
  const list = await familyFaces(family)
  if (!list) return { ok: false, reason: 'unavailable' }
  const faces = facesForWeight(list.faces, weight, !!style.italic)
  const out: SfntFace[] = []
  for (const [face, chars] of sliceText(list, faces, text)) {
    const sfnt = await hostedFile(family, face)
    if (!sfnt) return { ok: false, reason: 'unavailable' }
    if (forbidsEmbedding(sfnt)) return { ok: false, reason: 'restricted-license' }
    const axes = pinnedAxes(face, style)
    out.push({ bytes: await subset.subset(sfnt, chars + ' ', { weight, axes }), text: chars })
  }
  return { ok: true, faces: out }
}

/**
 * A device font: its file through Local Font Access, only when the user has already
 * granted it (never a prompt here). A face inside a collection is found by its own
 * PostScript name.
 */
async function deviceFaces(
  family: string,
  weight: number,
  text: string,
  whole: boolean,
): Promise<SfntResult> {
  const file = await deviceFaceFile(family, weight >= 600, false)
  if (!file) return { ok: false, reason: 'unavailable' }
  const { bytes, faceIndex } = file
  if (forbidsEmbedding(bytes, faceIndex)) return { ok: false, reason: 'restricted-license' }
  const chars = whole ? faceCharacters(bytes, faceIndex) : text + ' '
  return {
    ok: true,
    faces: [{ bytes: await subset.subset(bytes, chars, { weight, faceIndex }), text }],
  }
}

/**
 * A hosted slice cut to `text` (plus the space), its axes kept, as TrueType: the Used
 * characters scope of the HTML and SVG exports (docs/spec/font-embedding.md, 7).
 */
export async function hostedSliceSubset(
  family: string,
  face: HostedFace,
  text: string,
): Promise<Uint8Array | null> {
  const sfnt = await hostedFile(family, face)
  return sfnt && subset.subset(sfnt, text + ' ')
}

/**
 * The bytes a PDF writer embeds to draw `text` in `family` at `weight`: subsets of the
 * GladOffice font (WOFF2 decoded, a variable font pinned to the weight and `style`'s width
 * and axes, italic faces for italic text where the family has them), or of the installed
 * face. A face whose OS/2 `fsType` forbids embedding gives `restricted-license`.
 * `whole`: an installed face keeps every character (cut out of its collection and pinned
 * to the weight; the HTML and SVG exports' Whole font and Used slices); hosted faces are
 * always cut.
 */
export async function sfntBytes(
  family: string,
  weight: number,
  text: string,
  style: SfntStyle = {},
  { whole = false }: { whole?: boolean } = {},
): Promise<SfntResult> {
  const chars = [...new Set(text)].join('')
  try {
    return HOSTED[family]
      ? await gladofficeFaces(family, weight, chars, style)
      : await deviceFaces(family, weight, chars, whole)
  } catch {
    // a file the decoder or the subsetter cannot read
    return { ok: false, reason: 'unavailable' }
  }
}
