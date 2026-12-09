// SPDX-License-Identifier: Apache-2.0
import {
  FACE_STYLES,
  type EmbedFace,
  type EmbedFontRow,
  type FaceStyle,
  type FontEmbedScope,
  type FontEmbedSetting,
  type FontUse,
  type KeptFamily,
  type StoredFace,
} from '@gladoffice/platform/font-embed'
import { normaliseName } from '../device'
import { deviceFaceFile } from '../device-faces'
import { type HostedFace } from '../hosted'
import { facesForWeight, familyFaces } from '../loader'
import {
  characterMap,
  faceCharacters,
  faceStyle,
  forbidsSubsetting,
  missingCharacters,
} from '../sfnt'
import { hostedFile, pinnedAxes, sliceText, subset } from '../sfnt-bytes'
import { mergeSlices } from './merge'
import { officeFace } from './office-face'
import { chosenFamilies, fontEmbedRows, sourceStatus } from './status'

/**
 * The faces each format writes (docs/spec/font-embedding.md, section 4): static
 * instances at 400 and 700, upright and italic, whole, of the slices the text touches or
 * cut to its characters (the scope, section 3), and the opened file's own faces written
 * back unchanged.
 */

const isBold = (style: FaceStyle) => style === 'bold' || style === 'boldItalic'
const isItalic = (style: FaceStyle) => style === 'italic' || style === 'boldItalic'

/**
 * Where a style's text goes when the family has no such face: Word and PowerPoint slant
 * or embolden the face they have, so no style is synthesized here.
 */
const FALLBACK: Record<FaceStyle, readonly FaceStyle[]> = {
  regular: ['regular'],
  bold: ['bold', 'regular'],
  italic: ['italic', 'regular'],
  boldItalic: ['boldItalic', 'bold', 'italic', 'regular'],
}

/** A face a source cuts for `text` (plus the space) as `scope` says. */
type Cut = (text: string, scope: FontEmbedScope) => Promise<Uint8Array>
/** A family's face for a style, or null when the family has none. */
type Source = (style: FaceStyle) => Promise<Cut | null>

/**
 * The hosted faces a style draws with and the weight they are pinned to: 400, or 700 for
 * bold, else the nearest heavier weight; italic only from italic faces.
 */
function hostedStyle(
  all: HostedFace[],
  style: FaceStyle,
): { faces: HostedFace[]; weight: number } | null {
  const styled = all.filter((f) => !!f.italic === isItalic(style))
  if (!styled.length) return null
  if (!isBold(style)) {
    const faces = facesForWeight(styled, 400, isItalic(style))
    const [lo, hi] = faces[0]!.weight
    return { faces, weight: Math.min(hi, Math.max(lo, 400)) }
  }
  const covering = styled.filter((f) => f.weight[0] <= 700 && 700 <= f.weight[1])
  if (covering.length) return { faces: covering, weight: 700 }
  const heavier = styled.map((f) => f.weight[0]).filter((w) => w > 700)
  if (!heavier.length) return null
  const weight = Math.min(...heavier)
  return { faces: styled.filter((f) => f.weight[0] === weight), weight }
}

/** A GladOffice family: its slices' pinned subsets, merged into one face. */
function hostedSource(family: string): Source {
  const list = familyFaces(family)
  return async (style) => {
    const faces = await list
    if (!faces) throw new Error(`No faces for ${family}`)
    const pick = hostedStyle(faces.faces, style)
    if (!pick) return null
    return async (text, scope) => {
      const files = new Map<HostedFace, Promise<Uint8Array>>()
      const file = (face: HostedFace) => {
        let read = files.get(face)
        if (!read) {
          read = hostedFile(family, face).then((bytes) => {
            if (!bytes) throw new Error(`${family}: ${face.file} cannot be read`)
            return bytes
          })
          files.set(face, read)
        }
        return read
      }
      const maps = new Map<HostedFace, Map<number, number>>()
      const mapOf = async (face: HostedFace) => {
        let map = maps.get(face)
        if (!map) maps.set(face, (map = characterMap(await file(face))))
        return map
      }
      const charsOf = async (list: readonly HostedFace[]) => {
        const all = new Set<number>()
        for (const face of list) for (const code of (await mapOf(face)).keys()) all.add(code)
        let chars = ''
        for (const code of all) chars += String.fromCodePoint(code)
        return chars
      }
      // a character a slice's range claims but its file lacks goes to another slice that has it
      const partition = async (chars: string, within: readonly HostedFace[]) => {
        const parts = new Map<HostedFace, string>()
        for (const [face, part] of sliceText(faces, within, chars)) {
          const map = await mapOf(face)
          for (const char of part) {
            let owner = face
            if (!map.has(char.codePointAt(0)!))
              for (const other of [...within].reverse()) {
                if (other === face || !sliceText(faces, [other], char).size) continue
                if ((await mapOf(other)).has(char.codePointAt(0)!)) {
                  owner = other
                  break
                }
              }
            parts.set(owner, (parts.get(owner) ?? '') + char)
          }
        }
        return parts
      }
      let parts: Map<HostedFace, string>
      if (scope === 'font') parts = await partition(await charsOf(pick.faces), pick.faces)
      else {
        parts = await partition([...new Set(`${text} `)].join(''), pick.faces)
        // Used slices: every character of each slice the text touches
        const touched = pick.faces.filter((face) => parts.has(face))
        if (scope === 'slices') parts = await partition(await charsOf(touched), touched)
      }
      // the slice drawing the space first: its GSUB, GPOS and GDEF serve the merged face
      const ordered = [...parts].sort(([, a], [, b]) => +b.includes(' ') - +a.includes(' '))
      const slices: Uint8Array[] = []
      for (const [face, part] of ordered) {
        const options = { weight: pick.weight, axes: pinnedAxes(face) }
        slices.push(await subset.subset(await file(face), part, options))
      }
      return mergeSlices(slices)
    }
  }
}

/** An installed family: its face for the style, whole when its `fsType` forbids subsetting. */
function deviceSource(family: string): Source {
  return async (style) => {
    const file = await deviceFaceFile(family, isBold(style), isItalic(style))
    if (!file) return null
    const { bytes, faceIndex } = file
    const own = faceStyle(bytes, faceIndex)
    if (isItalic(style) !== own.italic || isBold(style) !== own.weight >= 600) return null
    return async (text, scope) => {
      // a device font has no slices: whole unless cut to the characters
      const whole = scope !== 'characters' || forbidsSubsetting(bytes, faceIndex)
      const chars = whole ? faceCharacters(bytes, faceIndex) : [...new Set(`${text} `)].join('')
      return subset.subset(bytes, chars, { faceIndex, weight: own.weight })
    }
  }
}

/** One family's faces: stored ones back as they were unless a source must cut them again. */
async function familyEmbed(
  family: string,
  text: Partial<Record<FaceStyle, string>>,
  stored: readonly StoredFace[],
  source: Source | null,
  scope: FontEmbedScope,
): Promise<EmbedFace[]> {
  const storedOf = (style: FaceStyle) => stored.find((face) => face.style === style)
  const cuts = new Map<FaceStyle, Promise<Cut | null>>()
  const cutOf = (style: FaceStyle) => {
    if (!source) return Promise.resolve(null)
    let cut = cuts.get(style)
    if (!cut) cuts.set(style, (cut = source(style)))
    return cut
  }
  // each used style's text, gathered on the face that draws it
  const target = new Map<FaceStyle, string>()
  for (const style of FACE_STYLES) {
    const chars = text[style]
    if (chars === undefined) continue
    for (const alt of FALLBACK[style])
      if (storedOf(alt) || (await cutOf(alt))) {
        target.set(alt, (target.get(alt) ?? '') + chars)
        break
      }
  }
  // Word reads a family's characters from its Regular face: every face holds the family's
  // whole text, and the Regular face is written with the others (section 4)
  // A Regular face added only for that never costs the family its other faces when it fails
  const extraRegular =
    target.size > 0 &&
    !target.has('regular') &&
    !!(storedOf('regular') || (await cutOf('regular').catch(() => null)))
  if (extraRegular) target.set('regular', '')
  const all = [...new Set([...target.values()].join(''))].join('')
  for (const style of target.keys()) target.set(style, all)
  const finish = async (cut: Cut, chars: string, style: FaceStyle) =>
    officeFace(await cut(chars, scope), family, style)
  const out: EmbedFace[] = []
  for (const style of FACE_STYLES) {
    const own = storedOf(style)
    const chars = target.get(style)
    if (own) {
      const needs = chars !== undefined && missingCharacters(own.bytes, chars) !== ''
      const cut = needs ? await cutOf(style).catch(() => null) : null
      const bytes = cut && (await finish(cut, chars!, style).catch(() => null))
      out.push(
        bytes
          ? { family, style, bytes, stored: false }
          : { family, style, bytes: own.bytes, stored: true },
      )
      continue
    }
    if (chars === undefined) continue
    const cut = await cutOf(style)
    if (!cut) continue
    const made = finish(cut, chars, style)
    const bytes = extraRegular && style === 'regular' ? await made.catch(() => null) : await made
    if (bytes) out.push({ family, style, bytes, stored: false })
  }
  return out
}

/** Each family's characters per style, gathered over its uses. */
function textByFamily(uses: readonly FontUse[]): Map<string, Partial<Record<FaceStyle, string>>> {
  const out = new Map<string, Partial<Record<FaceStyle, string>>>()
  for (const use of uses) {
    const key = normaliseName(use.family)
    const text = out.get(key) ?? {}
    out.set(key, text)
    for (const style of FACE_STYLES) {
      const chars = use.text[style]
      if (typeof chars === 'string') text[style] = (text[style] ?? '') + chars
    }
  }
  return out
}

/** The faces to write for `setting`, and the chosen families that stay names. */
export async function embedFaces(
  uses: readonly FontUse[],
  stored: readonly StoredFace[],
  setting: FontEmbedSetting,
): Promise<{ faces: EmbedFace[]; kept: KeptFamily[] }> {
  const faces: EmbedFace[] = []
  const kept: KeptFamily[] = []
  if (!setting.embed) return { faces, kept }
  const rows = await fontEmbedRows(uses, stored)
  const texts = textByFamily(uses)
  for (const family of chosenFamilies(rows, setting)) {
    const row = rows.find((r) => r.family === family) as EmbedFontRow
    if (!row.selectable) {
      kept.push({ family, reason: row.status })
      continue
    }
    const key = normaliseName(family)
    const own = stored.filter((face) => normaliseName(face.family) === key)
    const from = row.status === 'stored' ? await sourceStatus(family) : row.status
    const source =
      from === 'hosted' ? hostedSource(family) : from === 'device' ? deviceSource(family) : null
    try {
      const written = await familyEmbed(family, texts.get(key) ?? {}, own, source, setting.scope)
      if (written.length) faces.push(...written)
      else kept.push({ family, reason: 'unreadable' })
    } catch {
      // a network error, a file the decoder or the subsetter refuses
      kept.push({ family, reason: 'unreadable' })
    }
  }
  return { faces, kept }
}
