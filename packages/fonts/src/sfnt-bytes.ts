// SPDX-License-Identifier: Apache-2.0
import { fetchSubsetWasm, subsetter } from '@gladoffice/pdf-text/subset'
import { deviceFontFile, grantedDeviceFonts, pickLocalFontFace } from './device'
import { HOSTED, type HostedFace } from './hosted'
import { facesForWeight, familyFaces, inRange } from './loader'
import { faceIndexOf, forbidsEmbedding } from './sfnt'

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

const subset = subsetter(fetchSubsetWasm)

async function woff2ToSfnt(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: decompress } = await import('woff2-encoder/decompress')
  return decompress(bytes)
}

async function fetchBytes(url: string | undefined): Promise<Uint8Array | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

/**
 * An GladOffice family: its files are cut by unicode-range, so each file the text touches
 * gives one subset (a font cannot be merged back from its shards). Each character goes
 * to the file the browser draws it from: the last declared one whose range covers it.
 */
async function gladofficeFaces(family: string, weight: number, text: string): Promise<SfntResult> {
  const list = await familyFaces(family)
  if (!list) return { ok: false, reason: 'unavailable' }
  const faces = facesForWeight(list.faces, weight)
  const covers = faces.map((f) => (f.r === undefined ? () => true : inRange(list.ranges[f.r]!)))
  const textOf = new Map<HostedFace, string>()
  for (const char of text) {
    let at = covers.length - 1
    while (at >= 0 && !covers[at]!(char.codePointAt(0)!)) at--
    if (at >= 0) textOf.set(faces[at]!, (textOf.get(faces[at]!) ?? '') + char)
  }
  const { fontFileUrl } = await import('./urls')
  const out: SfntFace[] = []
  for (const [face, chars] of textOf) {
    const woff2 = await fetchBytes(fontFileUrl(HOSTED[family]!.slug, face.file))
    if (!woff2) return { ok: false, reason: 'unavailable' }
    const sfnt = await woff2ToSfnt(woff2)
    if (forbidsEmbedding(sfnt)) return { ok: false, reason: 'restricted-license' }
    out.push({ bytes: await subset.subset(sfnt, chars, { weight }), text: chars })
  }
  return { ok: true, faces: out }
}

/**
 * A device font: its file through Local Font Access, only when the user has already
 * granted it (never a prompt here). A face inside a collection is found by its own
 * PostScript name.
 */
async function deviceFaces(family: string, weight: number, text: string): Promise<SfntResult> {
  const fonts = await grantedDeviceFonts()
  const font = fonts && pickLocalFontFace(fonts, weight >= 600 ? `${family} Bold` : family)
  const file = font && (await deviceFontFile(font))
  if (!font || !file) return { ok: false, reason: 'unavailable' }
  const faceIndex = faceIndexOf(file, font.postscriptName)
  if (forbidsEmbedding(file, faceIndex)) return { ok: false, reason: 'restricted-license' }
  return {
    ok: true,
    faces: [{ bytes: await subset.subset(file, text, { weight, faceIndex }), text }],
  }
}

/**
 * The bytes a PDF writer embeds to draw `text` in `family` at `weight`: subsets of the
 * GladOffice font (WOFF2 decoded, a variable font pinned to the weight), or of the installed
 * face. A face whose OS/2 `fsType` forbids embedding gives `restricted-license`.
 */
export async function sfntBytes(family: string, weight: number, text: string): Promise<SfntResult> {
  const chars = [...new Set(text)].join('')
  try {
    return HOSTED[family]
      ? await gladofficeFaces(family, weight, chars)
      : await deviceFaces(family, weight, chars)
  } catch {
    // a file the decoder or the subsetter cannot read
    return { ok: false, reason: 'unavailable' }
  }
}
