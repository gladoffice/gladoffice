// SPDX-License-Identifier: Apache-2.0
// The drawing's Info as an op of the SVG catalog (docs/spec/document-info.md, Agents;
// svg-editor.md, File format, Info): the shared setDocumentInfo with the common metadata
// only, a pure project → project step, so in the app it is in the batch's history step.
import {
  INFO_OP,
  INFO_OP_NOTE,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  infoOpSchema,
  patchInfo,
  type InfoOpOptions,
} from '@gladoffice/gladformat/metadata-op'
import { sameMetadata } from '@gladoffice/gladformat/metadata'
import type { JsonSchema, OpEntry } from '@gladoffice/platform/op-catalog'
import type { Project } from '../model/types'

export const SVG_INFO_OP = INFO_OP

const OFFICE_ONLY = new Set(['subject', 'category', 'company'])
const OPTIONS: InfoOpOptions = {
  elsewhere: (key) =>
    OFFICE_ONLY.has(key) ? 'only Office documents and designs have it' : undefined,
}

const ABOUT =
  "the drawing's Info, the common metadata of every GladOffice format, saved in the model and as Dublin Core; svg_read gives it as info"

/** The op's fields and note as the catalog's op definitions take them. */
export const SVG_INFO_DEF = {
  group: 'document' as const,
  note: `${ABOUT}: ${INFO_OP_NOTE}`,
  fields: Object.fromEntries(
    Object.entries(infoOpSchema(OPTIONS).properties!).filter(([key]) => key !== 'op'),
  ) as Record<string, JsonSchema>,
  examples: [
    '{"op":"setDocumentInfo","title":"Harbour at dawn","authors":[{"name":"Ada Lovelace","role":"artist"}],"license":"CC-BY-4.0","language":["en"]}',
  ],
}

/** The op's catalog entry: the shared one. */
export const svgInfoEntry = (): OpEntry => ({
  ...infoOpEntry('document', ABOUT, OPTIONS),
  examples: SVG_INFO_DEF.examples,
})

/** Why the op is refused, or null. */
export const svgInfoError = (op: unknown): string | null => infoOpError(op, OPTIONS)

/** The drawing with the op's fields over its info; the same project when nothing changes. */
export function setInfo(project: Project, op: Record<string, unknown>): Project {
  const info = patchInfo(project.info, infoOpPatch(op))
  if (sameMetadata(info, project.info ?? {})) return project
  const { info: _old, ...rest } = project
  return Object.keys(info).length ? { ...rest, info } : rest
}
