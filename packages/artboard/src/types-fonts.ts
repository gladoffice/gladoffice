// SPDX-License-Identifier: Apache-2.0
import type { FaceStyle, FontEmbedScope } from '@gladoffice/platform/font-embed'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'

/** One embedded face of a `.glad` file: a static single-face TrueType or OpenType file. */
export interface DocFontFile {
  family: string
  style: FaceStyle
  /** the file as a `data:font/ttf` or `data:font/otf` URL (`media/<16 hex>.ttf` in the package) */
  src: string
}

/**
 * The document's font embedding (docs/spec/font-embedding.md, 1 and 5; schema 6): the stored
 * setting and, in a saved file, the faces it carries.
 */
export interface DocFonts {
  /** embed fonts when saving */
  embed: boolean
  /** how much of each font to embed; defaults to Used characters */
  scope?: FontEmbedScope
  /** read-only legacy flag from files written before scope */
  subset?: boolean
  /** the families chosen; absent: the default choice (hosted and stored families) */
  families?: string[]
  /** the faces the file carries; the editor keeps them aside while the document is open */
  files?: DocFontFile[]
}

export interface FontsDoc {
  /** embedded fonts (schema 6); absent: no embedding */
  fonts?: DocFonts
}

/** Document properties › Info (docs/spec/document-info.md; schema 5), its fields with a value. */
export interface InfoDoc {
  /** title, author and, in a deck, subject, keywords, company, category and comments */
  info?: DocInfo
}
