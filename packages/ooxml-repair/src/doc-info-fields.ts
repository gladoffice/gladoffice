// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md): its fields, without any reader, so
// a dialog, the `.glad` format and the CLI can name them at no cost. Info is the common
// metadata (docs/format/README.md, Common metadata) and three fields of Office's own.
import { METADATA_FIELDS, cleanMetadata, type Metadata } from '@gladoffice/gladformat/metadata'

/** Office's fields beside the common metadata: `dc:subject`, `cp:category`, `Company` */
export const OFFICE_INFO_FIELDS = ['subject', 'category', 'company'] as const
export type OfficeInfoField = (typeof OFFICE_INFO_FIELDS)[number]

export const DOC_INFO_FIELDS = [...METADATA_FIELDS, ...OFFICE_INFO_FIELDS] as const
export type DocInfoField = (typeof DOC_INFO_FIELDS)[number]
/** the fields with a value; an absent or empty field has none */
export type DocInfo = Metadata & Partial<Record<OfficeInfoField, string>>

/** The Info without its empty fields, in field order. */
export function cleanDocInfo(info: DocInfo): DocInfo {
  const out: DocInfo = cleanMetadata(info)
  for (const field of OFFICE_INFO_FIELDS) if (info[field]) out[field] = info[field]
  return out
}

/**
 * The Info a save writes when "Remove personal information" is on: without the authors and
 * the company, which the scrub removed from the package and Info must not write back.
 */
export function withoutPersonalInfo(info: DocInfo): DocInfo {
  const { authors: _authors, company: _company, ...rest } = info
  return rest
}

/** Two Infos say the same: every field equal, an empty one equal to an absent one. */
export const sameDocInfo = (a: DocInfo, b: DocInfo): boolean =>
  JSON.stringify(cleanDocInfo(a)) === JSON.stringify(cleanDocInfo(b))
