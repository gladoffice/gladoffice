// SPDX-License-Identifier: Apache-2.0
/**
 * The font bytes a Docs PDF export embeds besides its metric-compatible faces
 * (docs/spec/docs-pdf-export.md, Faces), from `sfntBytes`: subsets of the document's
 * own families that the sheets draw (a GladOffice font Docs draws, or a device font the
 * user has already granted Local Font Access to; never a prompt), of the GladOffice
 * Noto Sans SC for the CJK fallback, and of the fallbacks of other scripts
 * (`scriptFaces`). Each subset becomes a face of its own, served to the face loader from
 * memory under its own URL. The CJK fallback's subsets are shared with the page pictures
 * (`cjkFallback`), so each character is cut once per export.
 */
import { HOSTED, scriptFaces, sfntBytes, type SfntFace, type SfntResult } from '@gladoffice/fonts'
import type { FaceSource } from '@gladoffice/pdf-text'
import { hostedFamily, gladofficeFamily } from '../../renderer/gladoffice-fonts'
import { cleanFamily, drawnStyle, ownKey, type ExportFonts } from './faces'
import { sheetNodes } from './sheets'

/** Characters from here up may need the CJK fallback (radicals, kana, ideographs, fullwidth forms). */
const CJK_FROM = 0x2e80
const CJK_FAMILY = 'Noto Sans SC'
const CJK_SERIF_FAMILY = 'Noto Serif SC'

interface PreparedFonts {
  fonts: ExportFonts
  /** the subsets' bytes, by face URL */
  bytes: ReadonlyMap<string, Uint8Array>
  /** the CJK fallback's subsets for any text, sharing those cut for the PDF text */
  cjk: CjkFallback
}

/**
 * Subsets of the CJK fallback that draw `text`, each with the characters of `text` it
 * draws; null when none can be read. `serif` cuts Noto Serif SC instead (the page pictures,
 * for text laid out in a serif CJK face).
 */
export type CjkFallback = (text: string, serif?: boolean) => Promise<SfntFace[] | null>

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
  // a GladOffice name Docs draws with a calibrated stand-in: not the face on the page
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
  const quotes = new Map<string, Set<string>>()
  // Noto Sans SC's files leave Hangul out
  const scripts = scriptFaces(sfntBytes, ['Noto Sans KR'])
  const view = sheets[0]?.ownerDocument.defaultView
  for (const node of view ? sheetNodes(sheets, NodeFilter.SHOW_TEXT) : []) {
    const text = node.nodeValue ?? ''
    const element = node.parentElement
    if (!element || !text.trim()) continue
    const style = view!.getComputedStyle(element)
    const { bold, italic } = drawnStyle(style)
    scripts.add(text, bold)
    for (const char of text) if (char.codePointAt(0)! >= CJK_FROM) cjk.add(char)
    const families = style.fontFamily.split(',')
    const first = cleanFamily(families[0]!)
    // These faces draw curly quotes at one em, below the usual CJK subset range.
    if (/^(?:n?simsun|宋体|Noto Serif CJK SC)$/i.test(first)) {
      const key = ownKey(first, bold, italic)
      const chars = quotes.get(key) ?? new Set<string>()
      for (const char of text) if ('‘’“”'.includes(char)) chars.add(char)
      if (chars.size) quotes.set(key, chars)
    }
    for (const raw of families) {
      const family = cleanFamily(raw)
      if (!named.has(family.toLowerCase())) continue
      const key = ownKey(family, bold, italic)
      let entry = wanted.get(key)
      if (!entry) wanted.set(key, (entry = { family, bold, italic, text: new Set() }))
      for (const char of text) entry.text.add(char)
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
    // a GladOffice family without a bold weight is drawn bold synthetically, as on the page
    const gladoffice = gladofficeFamily(entry.family)
    const bold = entry.bold && (!gladoffice || HOSTED[gladoffice]!.weights.some((w) => w >= 600))
    // GladOffice faces are upright: italic text in them is drawn slanted, as on the page
    quotes.delete(key)
    own.set(key, sources(result.faces, bold, entry.italic && !gladoffice))
  }
  const fallback = cjkFallback(CJK_FAMILY)
  const serif = cjkFallback(CJK_SERIF_FAMILY)
  const quoteFaces = quotes.size
    ? await serif([...quotes.values()].flatMap((chars) => [...chars]).join(''))
    : null
  const quoteSources = quoteFaces ? sources(quoteFaces, false, false) : []
  const faces = cjk.size ? await fallback([...cjk].join('')) : null
  return {
    fonts: {
      own,
      quotes: new Map([...quotes.keys()].map((key) => [key, quoteSources])),
      cjk: faces ? sources(faces, false, false) : [],
      scripts: (await scripts.faces())
        .flatMap(({ face, bold }) => sources([face], bold, false))
        .map((source) => ({ ...source, fallback: true })),
      documentFamilies: named,
    },
    bytes,
    cjk: (text, wantSerif) => (wantSerif ? serif(text) : fallback(text)),
  }
}

/**
 * The CJK fallback of one export (the PDF text's, and the page pictures' stand-in for
 * large CJK faces). Decoding and cutting the Noto Sans SC files is the slow part, so
 * each character is cut once: a request cuts only the characters not asked before and
 * is answered from every subset cut so far, each given with just the characters of the
 * request it draws. Requests run one at a time.
 */
function cjkFallback(family: string): (text: string) => Promise<SfntFace[] | null> {
  const asked = new Set<string>()
  const cut: SfntFace[] = []
  let queue: Promise<unknown> = Promise.resolve()
  return (text) => {
    const run = queue.then(async () => {
      const wanted = new Set(text)
      const missing = [...wanted].filter((char) => !asked.has(char))
      if (missing.length) {
        const result = await sfntBytes(family, 400, missing.join(''))
        if (!result.ok) return null
        for (const char of missing) asked.add(char)
        cut.push(...result.faces)
      }
      return cut.flatMap((face) => {
        const chars = [...face.text].filter((char) => wanted.has(char)).join('')
        return chars ? [{ bytes: face.bytes, text: chars }] : []
      })
    })
    queue = run.catch(() => undefined)
    return run
  }
}
