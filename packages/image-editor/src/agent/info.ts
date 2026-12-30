// SPDX-License-Identifier: Apache-2.0
// The picture's Info as an image op (docs/spec/image-editor.md, AI › document;
// docs/spec/document-info.md, Agents): the shared setDocumentInfo with the fields a PNG
// holds, applied as a step of the batch's one undo step.
import {
  INFO_OP,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  patchInfo,
  type InfoOpOptions,
} from '@gladoffice/gladformat/metadata-op'
import { sameMetadata, type Metadata } from '@gladoffice/gladformat/metadata'
import type { PictureDoc } from '../doc'
import type { OpDef } from './catalog'

export { INFO_OP }

/** the Info fields a PNG holds (formats/png-info.ts) */
export const IMAGE_INFO_FIELDS = [
  'title',
  'description',
  'authors',
  'license',
  'licenseText',
  'source',
] as const
export type ImageInfo = Pick<Metadata, (typeof IMAGE_INFO_FIELDS)[number]>

const OPTIONS: InfoOpOptions = {
  fields: IMAGE_INFO_FIELDS,
  elsewhere: (field) =>
    field === 'keywords' || field === 'language' ? 'a PNG cannot hold it' : undefined,
}

const ENTRY = infoOpEntry(
  'document',
  "the picture's Info, written into a PNG or .gladimage save (Title, Author, Description, Copyright, Source); `image_read` shows it",
  OPTIONS,
)

export const INFO_OP_DEF: OpDef = {
  op: INFO_OP,
  group: 'document',
  // the history names a batch that starts with it "AI: Document info"
  name: 'documentInfo',
  note: ENTRY.note!,
  fields: {},
  schema: ENTRY.schema!,
  check: (raw) => infoOpError(raw, OPTIONS),
  examples: [
    '{"op":"setDocumentInfo","title":"Harbour at dawn","authors":[{"name":"Ada Lovelace"}],"license":"CC-BY-4.0"}',
  ],
}

const set = (doc: PictureDoc, info: ImageInfo) => {
  if (Object.keys(info).length) doc.info = info
  else delete doc.info
}

/** sets the op's fields over the picture's Info as a step; its summary line */
export function setPictureInfo(doc: PictureDoc, raw: Record<string, unknown>): string {
  const before = doc.info ?? {}
  const after = patchInfo<ImageInfo>(before, infoOpPatch(raw))
  if (sameMetadata(before, after)) return 'Info unchanged'
  set(doc, after)
  doc.record({
    label: 'documentInfo',
    bytes: 0,
    undo: () => set(doc, before),
    redo: () => set(doc, after),
  })
  return `Info: ${JSON.stringify(after)}`
}
