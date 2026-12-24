// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding on save: the shared types (docs/spec/font-embedding.md). Every format
 * (docx, pptx, .glad) and the SVG export's list speak these.
 */

/** A static face: regular 400, bold 700, upright or italic. */
export type FaceStyle = 'regular' | 'bold' | 'italic' | 'boldItalic'

export const FACE_STYLES: readonly FaceStyle[] = ['regular', 'bold', 'italic', 'boldItalic']

/**
 * How much of each font goes in (section 3): `font` every slice or the whole face,
 * `slices` the hosted slices the text touches (device fonts whole), `characters` the
 * characters the text uses.
 */
export type FontEmbedScope = 'font' | 'slices' | 'characters'

export const FONT_EMBED_SCOPES: readonly FontEmbedScope[] = ['font', 'slices', 'characters']

/** The document's stored choice (section 1). */
export interface FontEmbedSetting {
  /** embed fonts when saving */
  embed: boolean
  /** Whole font, Used slices or Used characters; documents default to `characters` */
  scope: FontEmbedScope
  /** the families chosen; null = the default choice (hosted and stored families) */
  families: string[] | null
}

export const DEFAULT_FONT_EMBED_SETTING: Readonly<FontEmbedSetting> = Object.freeze({
  embed: false,
  scope: 'characters',
  families: null,
})

/** Whether two settings choose the same; the families in any order. */
export function sameFontEmbedSetting(a: FontEmbedSetting, b: FontEmbedSetting): boolean {
  if (a.embed !== b.embed || a.scope !== b.scope) return false
  if (a.families === null || b.families === null) return a.families === b.families
  return (
    a.families.length === b.families.length &&
    a.families.every((family) => b.families!.includes(family))
  )
}

/** A family the saved file names, and the characters it draws per style. */
export interface FontUse {
  family: string
  text: Partial<Record<FaceStyle, string>>
}

/** A face the opened file embeds: one single-face sfnt (TrueType or OpenType). */
export interface StoredFace {
  family: string
  style: FaceStyle
  bytes: Uint8Array
}

/** Section 3: why a family can or cannot be embedded. */
export type EmbedStatus =
  'hosted' | 'stored' | 'device' | 'no-access' | 'no-browser-access' | 'metric-only' | 'missing'

/** One row of the list. */
export interface EmbedFontRow {
  family: string
  status: EmbedStatus
  /** the user may check it */
  selectable: boolean
  /** checked by the default choice */
  checked: boolean
  /** a device font: `*` and the shared footnote */
  star: boolean
  /** the styles the document uses */
  styles: FaceStyle[]
  /** the face the editor draws a replaced family with (section 10); absent: the browser picks */
  standIn?: string
}

/** A family drawn here in another face: Save As and Export warn first (section 10). */
export interface ReplacedFont {
  family: string
  /** null: the browser picks the face */
  face: string | null
}

/** A face to write: one static, single-face TrueType or OpenType file. */
export interface EmbedFace {
  family: string
  style: FaceStyle
  bytes: Uint8Array
  /** the opened file's own bytes, unchanged */
  stored: boolean
}

/** A chosen family that stays a name, and why. */
export interface KeptFamily {
  family: string
  reason: EmbedStatus | 'unreadable'
}

/** What an editor gives the Save As row and Document properties. */
export interface FontEmbedState {
  rows: EmbedFontRow[]
  setting: FontEmbedSetting
}
