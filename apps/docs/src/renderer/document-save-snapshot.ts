// SPDX-License-Identifier: Apache-2.0
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { FileActionContext } from './file-actions'

declare const saveReceiptBrand: unique symbol
/** Opaque receipt recognized only by the document controller that issued it. */
export type DocumentSaveReceipt = { readonly [saveReceiptBrand]: true }

export type DocumentDraftSnapshot = { editor: object; body: ProseMirrorNode; dirty: boolean }

/** Save identity excludes selection and file naming, which do not change content. */
export function captureDocumentSaveSnapshot(
  context: FileActionContext,
  draft: DocumentDraftSnapshot | null = null,
) {
  return {
    owner: context.doc?.parsed,
    draft,
    body: context.editor?.state.doc,
    values: [
      context.section,
      context.sections,
      context.trailingStartType,
      context.pageColor,
      context.header,
      context.footer,
      context.hfVariants,
      context.sectionHfEdits,
      context.hfLinks,
      context.titlePg,
      context.evenOddHf,
      context.mirrorMargins,
      context.pgNumEdit,
      context.pgNumDirtySections,
      context.pendingNumbering,
      context.defaultFonts,
      context.styleUpserts,
      context.comments,
      context.watermark,
      context.watermarkStyle,
      context.watermarkPicture,
      context.inkAnnotations,
      context.footnotes,
      context.endnotes,
      context.sources,
      context.zoteroDocumentData,
      context.themeFonts,
      context.themeColors,
      context.protection,
      context.writeProtection,
      context.removePersonalInfo,
    ],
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
    a.values.every((value, index) => Object.is(value, b.values[index])) &&
    (a.draft && b.draft && a.draft.editor === b.draft.editor
      ? a.draft.body.eq(b.draft.body)
      : !b.draft?.dirty)
  )
}
export function savedBytesEqual(first: Uint8Array, second: Uint8Array): boolean {
  return (
    first === second ||
    (first.byteLength === second.byteLength &&
      first.every((value, index) => value === second[index]))
  )
}
