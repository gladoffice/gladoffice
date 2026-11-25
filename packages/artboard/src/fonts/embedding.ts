// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding on save in Design, Slides, Website & App and Video
 * (docs/spec/font-embedding.md): the fonts a document uses, its stored setting
 * (`ArtboardDocument.fonts`), and the faces each save writes into a `.glad` or a `.pptx`.
 * Loaded on use (Save As, Document properties, a save that embeds), never in a first open.
 */
import {
  DEFAULT_FONT_EMBED_SETTING,
  type EmbedFace,
  type FaceStyle,
  type FontEmbedSetting,
  type FontEmbedState,
  type FontUse,
} from '@gladoffice/platform/font-embed'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { editor as editorStore } from '../store/editorStore.svelte'
import type { ArtboardDocument } from '../types'
import type { DocFonts } from '../types-fonts'
import { usage } from './embed'
import { storedFaces } from './deck-fonts'

/** the artboard editor's store, as components hold it */
type Editor = Pick<typeof editorStore, 'documentNow' | 'mapDocument' | 'dirty'>

/** the stored setting of a document; none stored: off, subset, the default choice */
export const settingOf = (fonts: DocFonts | undefined): FontEmbedSetting =>
  fonts
    ? { embed: fonts.embed, subset: fonts.subset ?? true, families: fonts.families ?? null }
    : { ...DEFAULT_FONT_EMBED_SETTING }

/** a weight drawn as PowerPoint's and Word's bold */
const styleOf = (weight: number, italic: boolean): FaceStyle =>
  weight >= 600 ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular'

/**
 * The families the document's text draws in (pages and master pages: text runs, tables,
 * charts, forms, and the script fallbacks a run's characters take, which the PowerPoint
 * writer names too), each with its characters in every style it is drawn in.
 */
export function fontUses(doc: ArtboardDocument): FontUse[] {
  const pages = [...doc.pages, ...(doc.masters ?? []).map((master) => master.page)]
  return [...usage(pages)].map(([family, used]) => {
    let text = ''
    for (const cp of used.chars) text += String.fromCodePoint(cp)
    const styles = new Set([...used.instances.values()].map((i) => styleOf(i.weight, i.italic)))
    return { family, text: Object.fromEntries([...styles].map((style) => [style, text])) }
  })
}

/** The list for the Save As row and Document properties, and the stored setting. */
export async function fontEmbedState(editor: Pick<Editor, 'documentNow'>): Promise<FontEmbedState> {
  const doc = editor.documentNow
  const { fontEmbedRows } = await import('@gladoffice/fonts/embed')
  return { rows: await fontEmbedRows(fontUses(doc), storedFaces()), setting: settingOf(doc.fonts) }
}

const sameSetting = (a: FontEmbedSetting, b: FontEmbedSetting) =>
  a.embed === b.embed &&
  a.subset === b.subset &&
  JSON.stringify(a.families) === JSON.stringify(b.families)

/**
 * Store a new setting in the document (Save As, Document properties): a change to the
 * document, so it is unsaved, but not an undo step.
 */
export function setFontEmbedSetting(editor: Editor, setting: FontEmbedSetting): void {
  if (sameSetting(settingOf(editor.documentNow.fonts), setting)) return
  editor.mapDocument(
    (doc) => {
      doc.fonts = {
        embed: setting.embed,
        subset: setting.subset,
        ...(setting.families ? { families: [...setting.families] } : {}),
      }
    },
    { noHistory: true },
  )
  editor.dirty = true
}

/** The faces a save writes for the document's setting (none when it does not embed). */
async function facesFor(doc: ArtboardDocument, setting: FontEmbedSetting): Promise<EmbedFace[]> {
  if (!setting.embed) return []
  const { embedFaces } = await import('@gladoffice/fonts/embed')
  return (await embedFaces(fontUses(doc), storedFaces(), setting)).faces
}

/** A TrueType or OpenType (CFF) face, by its first four bytes. */
const fontType = (bytes: Uint8Array) =>
  String.fromCharCode(...bytes.subarray(0, 4)) === 'OTTO' ? 'font/otf' : 'font/ttf'

/** The document as a `.glad` save writes it: its setting with the faces it chooses. */
export async function gladWithFonts(doc: ArtboardDocument): Promise<ArtboardDocument> {
  if (!doc.fonts) return doc
  const { files: _held, ...fonts } = doc.fonts
  const faces = await facesFor(doc, settingOf(fonts))
  const files = faces.map(({ family, style, bytes }) => ({
    family,
    style,
    src: bytesToDataUrl(bytes, fontType(bytes)),
  }))
  return { ...doc, fonts: { ...fonts, ...(files.length ? { files } : {}) } }
}

/**
 * A PowerPoint save of the document with its fonts embedded as its setting says; the
 * bytes as they are for a document that stores no setting (a deck opened from a file that
 * embeds fonts stores the file's).
 */
export async function pptxWithFonts(bytes: Uint8Array, doc: ArtboardDocument): Promise<Uint8Array> {
  if (!doc.fonts) return bytes
  const setting = settingOf(doc.fonts)
  const [{ embedPptxFonts }, faces] = await Promise.all([
    import('../pptx/embed-fonts'),
    facesFor(doc, setting),
  ])
  return embedPptxFonts(bytes, faces, setting)
}
