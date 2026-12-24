// SPDX-License-Identifier: Apache-2.0
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { equalStoreValue } from './ai/document-stores'
import type { FileActionContext } from './file-actions'

declare const saveReceiptBrand: unique symbol
/** Opaque receipt recognized only by the document controller that issued it. */
export type DocumentSaveReceipt = { readonly [saveReceiptBrand]: true }

export type DocumentDraftSnapshot = { editor: object; body: ProseMirrorNode; dirty: boolean }

/** What a file holds outside the body text. */
export const DOCUMENT_SETTINGS = [
  'section',
  'sections',
  'trailingStartType',
  'pageColor',
  'header',
  'footer',
  'hfVariants',
  'sectionHfEdits',
  'hfLinks',
  'titlePg',
  'evenOddHf',
  'mirrorMargins',
  'pgNumEdit',
  'pgNumDirtySections',
  'pendingNumbering',
  'defaultFonts',
  'styleUpserts',
  'comments',
  'watermark',
  'watermarkStyle',
  'watermarkPicture',
  'inkAnnotations',
  'footnotes',
  'endnotes',
  'sources',
  'themeFonts',
  'themeColors',
  'protection',
  'writeProtection',
  'removePersonalInfo',
  'fontEmbedding',
  'docInfo',
] as const satisfies readonly (keyof FileActionContext)[]

/** Save identity excludes selection and file naming, which do not change content. */
export function captureDocumentSaveSnapshot(
  context: FileActionContext,
  draft: DocumentDraftSnapshot | null = null,
) {
  return {
    owner: context.doc?.parsed,
    draft,
    body: context.editor?.state.doc,
    values: DOCUMENT_SETTINGS.map((name) => context[name] ?? null),
  }
}
export type DocumentSaveSnapshot = ReturnType<typeof captureDocumentSaveSnapshot>
export function documentSaveSnapshotsEqual(
  a: DocumentSaveSnapshot,
  b: DocumentSaveSnapshot,
): boolean {
  return (
    a.owner === b.owner &&
    !!a.body &&
    !!b.body &&
    a.body.eq(b.body) &&
    a.values.length === b.values.length &&
    a.values.every((value, index) => equalStoreValue(value, b.values[index])) &&
    (a.draft && b.draft && a.draft.editor === b.draft.editor
      ? a.draft.body.eq(b.draft.body)
      : !b.draft?.dirty)
  )
}
