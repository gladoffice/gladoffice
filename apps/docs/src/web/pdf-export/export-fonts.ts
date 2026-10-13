// SPDX-License-Identifier: Apache-2.0
/**
 * The font bytes a Docs PDF export embeds besides its metric-compatible faces
 * (docs/spec/docs-pdf-export.md, Faces), from `sfntBytes`: subsets of the document's
 * own families that the sheets draw (an GladOffice font Docs draws, or a device font the
 * user has already granted Local Font Access to; never a prompt), and of the GladOffice
 * Noto Sans SC for the CJK fallback. Each subset becomes a face of its own, served to
 * the face loader from memory under its own URL.
 */
import { HOSTED, sfntBytes, type SfntFace, type SfntResult } from '@gladoffice/fonts'
import type { FaceSource } from '@gladoffice/pdf-text'
import { hostedFamily, gladofficeFamily } from '../../renderer/gladoffice-fonts'
import { cleanFamily, drawnStyle, ownKey, type ExportFonts } from './faces'

/** Characters from here up may need the CJK fallback (radicals, kana, ideographs, fullwidth forms). */
const CJK_FROM = 0x2e80
const CJK_FAMILY = 'Noto Sans SC'

export interface PreparedFonts {
  fonts: ExportFonts
  /** the subsets' bytes, by face URL */
  bytes: ReadonlyMap<string, Uint8Array>
}

interface Wanted {
  family: string
  bold: boolean
  italic: boolean
  text: Set<string>
}

/** The bytes of a document family at a style, or null when the page did not draw it. */
function familyBytes(wanted: Wanted): Promise<SfntResult> | null {
  const weight = wanted.bold ? 700 : 400
  const text = [...wanted.text].join('')
  const gladoffice = gladofficeFamily(wanted.family)
  if (gladoffice) return sfntBytes(gladoffice, weight, text)
  // an GladOffice name Docs draws with a calibrated stand-in: not the face on the page
  if (hostedFamily(wanted.family)) return null
  // a device font: its italic cut by name, its bold cut by weight
  return sfntBytes(wanted.italic ? `${wanted.family} Italic` : wanted.family, weight, text)
}

/** Reads the families and characters the sheets draw and fetches their subsets. */
export async function exportFonts(
  sheets: readonly HTMLElement[],
  documentFamilies: readonly string[],
): Promise<PreparedFonts> {
  const named = new Set(documentFamilies.map((family) => family.toLowerCase()))
  const wanted = new Map<string, Wanted>()
  const cjk = new Set<string>()
  for (const sheet of sheets) {
    const view = sheet.ownerDocument.defaultView!
    const walker = sheet.ownerDocument.createTreeWalker(sheet, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? ''
      const element = node.parentElement
      if (!element || !text.trim()) continue
      const style = view.getComputedStyle(element)
      const { bold, italic } = drawnStyle(style)
      for (const char of text) if (char.codePointAt(0)! >= CJK_FROM) cjk.add(char)
      for (const raw of style.fontFamily.split(',')) {
        const family = cleanFamily(raw)
        if (!named.has(family.toLowerCase())) continue
        const key = ownKey(family, bold, italic)
        let entry = wanted.get(key)
        if (!entry) wanted.set(key, (entry = { family, bold, italic, text: new Set() }))
        for (const char of text) entry.text.add(char)
      }
    }
  }
  const bytes = new Map<string, Uint8Array>()
  const sources = (faces: SfntFace[], bold: boolean, italic: boolean): FaceSource[] =>
    faces.map((face) => {
      const url = `gladoffice-export-font:${bytes.size}`
      bytes.set(url, face.bytes)
      return { url, bold, italic }
    })
  const own = new Map<string, FaceSource[]>()
  const results = await Promise.all(
    [...wanted].map(async ([key, entry]) => [key, entry, await familyBytes(entry)] as const),
  )
  for (const [key, entry, result] of results) {
    if (!result?.ok) continue
    // an GladOffice family without a bold weight is drawn bold synthetically, as on the page
    const gladoffice = gladofficeFamily(entry.family)
    const bold = entry.bold && (!gladoffice || HOSTED[gladoffice]!.weights.some((w) => w >= 600))
    // GladOffice faces are upright: italic text in them is drawn slanted, as on the page
    own.set(key, sources(result.faces, bold, entry.italic && !gladoffice))
  }
  const fallback = cjk.size ? await sfntBytes(CJK_FAMILY, 400, [...cjk].join('')) : null
  return {
    fonts: {
      own,
      cjk: fallback?.ok ? sources(fallback.faces, false, false) : [],
      documentFamilies: named,
    },
    bytes,
  }
}

/** Subsets of the CJK fallback for `text` (the page pictures' stand-in for large CJK faces). */
export async function cjkSubsets(text: string): Promise<SfntFace[] | null> {
  const result = await sfntBytes(CJK_FAMILY, 400, text)
  return result.ok ? result.faces : null
}
