// SPDX-License-Identifier: Apache-2.0
// The design's Info as an op of the shared design catalog (docs/spec/document-info.md,
// Agents): the shared setDocumentInfo with Office's three fields, run on the document as the
// Document properties dialog's OK sets `info`, so in the app it is in the batch's undo step.
import { OFFICE_INFO_FIELDS } from '@gladoffice/ooxml-repair/doc-info-fields'
import {
  INFO_OP,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  patchInfo,
} from '@gladoffice/gladformat/metadata-op'
import { rejectedOp, type OpEntry } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument } from '../types'

export const DESIGN_INFO_OP = INFO_OP

const OPTIONS = { extra: OFFICE_INFO_FIELDS }

/** The op's entry in the catalog's `document` group. */
export const designInfoEntry = (): OpEntry =>
  infoOpEntry(
    'document',
    "the document's Info (File › Document properties), the common metadata plus Office's subject, category and company (written into a deck's PowerPoint); design_read gives it as info",
    OPTIONS,
  )

/** Sets the fields `raw` gives over `doc.info` (none left: no info); refuses a malformed op. */
export function applyInfoOp(doc: ArtboardDocument, raw: unknown): { op: string } {
  const error = infoOpError(raw, OPTIONS)
  if (error) throw rejectedOp(error, { usage: `Usage: ${INFO_OP} ${designInfoEntry().signature}` })
  const info = patchInfo(doc.info, infoOpPatch(raw as Record<string, unknown>), OFFICE_INFO_FIELDS)
  if (Object.keys(info).length) doc.info = info
  else delete doc.info
  return { op: INFO_OP }
}
