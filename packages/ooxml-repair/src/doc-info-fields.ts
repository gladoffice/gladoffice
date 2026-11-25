// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md): its fields, without any reader, so
// a dialog, the `.glad` format and the CLI can name them at no cost.

export const DOC_INFO_FIELDS = [
  'title',
  'author',
  'subject',
  'keywords',
  'category',
  'comments',
  'company',
] as const
export type DocInfoField = (typeof DOC_INFO_FIELDS)[number]
/** the fields with a value; an absent or empty field has none */
export type DocInfo = Partial<Record<DocInfoField, string>>

/** Two Infos say the same: every field equal, an empty one equal to an absent one. */
export const sameDocInfo = (a: DocInfo, b: DocInfo): boolean =>
  DOC_INFO_FIELDS.every((field) => (a[field] ?? '') === (b[field] ?? ''))

/** The Info without its empty fields, in field order. */
export function cleanDocInfo(info: DocInfo): DocInfo {
  const out: DocInfo = {}
  for (const field of DOC_INFO_FIELDS) if (info[field]) out[field] = info[field]
  return out
}
