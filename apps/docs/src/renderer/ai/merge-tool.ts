// SPDX-License-Identifier: Apache-2.0
// The assistant's merge_records (docs/spec/cli-merge.md, In Docs): File › Mail merge… in one call.
import type { AgentToolDef } from '@gladoffice/docs-core/shared/ipc'
import type { ExportedFile } from '../../web/host'

/** The open document as a template, and its name without the extension. */
export type MergeTemplate = () => Promise<{ template: Uint8Array; stem: string }>

export const MERGE_TOOL: AgentToolDef = {
  name: 'merge_records',
  description:
    "Mail merge: fill this document's fields ({{Name}} or Word's MERGEFIELD) with each record and open all copies as ONE new unsaved document in a background tab, a section per record. This document is not modified. Write the {{fields}} into it first when it has none.",
  inputSchema: {
    type: 'object',
    properties: {
      records: {
        type: 'array',
        items: { type: 'object' },
        description: 'one object per copy: field name to text, e.g. {"Name": "Ada"}',
      },
      labels: {
        type: 'boolean',
        description:
          'the first table is a sheet of labels: its first cell is written into every cell of its width, a record each',
      },
    },
    required: ['records'],
  },
}

/** The merged document and what to tell of it; a text alone says why there is none. */
export async function mergeForAgent(
  input: Record<string, unknown>,
  read: MergeTemplate,
): Promise<string | { file: ExportedFile; output: string }> {
  const { MAX_MERGE_RECORDS, mergeFieldNames, recordsForFields } =
    await import('@gladoffice/docs-core/mail-merge')
  const { mergedDocument } = await import('../mail-merge')
  const given = input.records
  const isRecord = (each: unknown) => !!each && typeof each === 'object' && !Array.isArray(each)
  if (!Array.isArray(given) || !given.length || !given.every(isRecord))
    return 'records is required: an array of objects, one per copy.'
  if (given.length > MAX_MERGE_RECORDS) return `At most ${MAX_MERGE_RECORDS} records.`
  const rows = given.map((record: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(record).map(([key, value]) => [key, value == null ? '' : String(value)]),
    ),
  )
  const { template, stem } = await read()
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const fields = mergeFieldNames(template)
  const { records, missing } = recordsForFields(fields, headers, rows)
  if (missing.length === fields.length)
    return fields.length
      ? `No record has a value for the document's fields: ${fields.join(', ')}.`
      : 'The document has no {{fields}}. Write them where the copies differ, then merge.'
  const file = await mergedDocument({ template, stem, records, labels: input.labels === true })
  const left = missing.length ? ` Left as they are, without a value: ${missing.join(', ')}.` : ''
  return {
    file,
    output: `Merged ${rows.length} records into the unsaved document ${file.name} in a new tab. It is not saved; the current document is unchanged.${left}`,
  }
}
