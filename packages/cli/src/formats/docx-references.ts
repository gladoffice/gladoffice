// SPDX-License-Identifier: Apache-2.0
// The References tab headless (docs/spec/docs-shared-agent.md, References): the Docs
// assistant's reference tools as docs apply ops, with a block position where the app inserts
// at the selection, and the ribbon's index (Mark Entry, Insert Index). docs-core runs them.
import { camelCase, snakeCase } from '@gladoffice/platform/op-catalog'
import type { ReferenceStores } from '@gladoffice/docs-core/ai/reference-tools'
import type { JsonSchema } from '../op-catalog'
import type { OpenDocument } from './docx'

const BLOCK_INDEX: JsonSchema = {
  type: 'integer',
  minimum: 0,
  description: 'the block it goes into (0-based)',
}
const AFTER_TEXT: JsonSchema = {
  type: 'string',
  description: 'right after this text of the block; omitted = the block end',
}
const AFTER_BLOCK: JsonSchema = { type: 'integer', minimum: -1 }

/** the position fields each op adds to its in-app tool's input (the app uses the selection) */
const POSITION: Record<string, { properties: Record<string, JsonSchema>; required: string[] }> = {
  insertCitation: {
    properties: { blockIndex: BLOCK_INDEX, afterText: AFTER_TEXT },
    required: ['blockIndex'],
  },
  insertBibliography: { properties: { afterBlockIndex: AFTER_BLOCK }, required: [] },
}

const NOTES: Record<string, string> = {
  updateToc:
    "rebuilds the document's first table of contents from the current headings; the page numbers are left for Word, which updates the field when it opens the file",
  listSources: 'reads the citation sources (tags and titles, 20 from offset); changes nothing',
  addSource: 'a new citation source; the output gives its tag for insertCitation',
  insertCitation: 'the citation of a source tag (listSources or addSource) inside a block',
  insertBibliography:
    'a References heading and one paragraph per source, after a block (omitted = end of document)',
  markIndexEntry:
    'an index entry (Word XE field) for term inside a block; insertIndex lists the marked terms',
  insertIndex:
    'the index of every marked term, sorted, after a block (omitted = end of document); page numbers are left for Word',
}

/** the References ops, in guide order */
export const REFERENCE_OPS = Object.keys(NOTES)

/** the ops that only read: a batch of these writes no file back */
export const READING_OPS: ReadonlySet<string> = new Set(['listSources'])

/** each op's input schema: the in-app tool's with the position fields, or the index ops' own */
export function referenceSchemas(
  tools: readonly { name: string; inputSchema: unknown }[],
): Record<string, JsonSchema> {
  const out: Record<string, JsonSchema> = {}
  for (const tool of tools) {
    const op = camelCase(tool.name)
    const schema = JSON.parse(JSON.stringify(tool.inputSchema)) as JsonSchema
    const position = POSITION[op]
    if (position) {
      schema.properties = { ...schema.properties, ...position.properties }
      schema.required = [...(schema.required ?? []), ...position.required]
    }
    out[op] = schema
  }
  out.markIndexEntry = {
    type: 'object',
    properties: {
      term: { type: 'string', description: 'the index entry text' },
      blockIndex: BLOCK_INDEX,
      afterText: AFTER_TEXT,
    },
    required: ['term', 'blockIndex'],
  }
  out.insertIndex = { type: 'object', properties: { afterBlockIndex: AFTER_BLOCK } }
  return out
}

export const referenceNote = (op: string): string => NOTES[op]!

/** the open file's blocks and sources, which the save writes when they changed */
function stores(doc: OpenDocument): ReferenceStores {
  return {
    doc: { parsed: doc.parsed },
    get sources() {
      return doc.side.sources
    },
    setSources(next) {
      doc.side.sources = next
    },
    setSourcesDirty(value) {
      doc.side.sourcesDirty = value
    },
  }
}

/** One References op on the open document; tracked by `trackAuthor` like the app's tracked run. */
export function runReferenceOp(
  doc: OpenDocument,
  op: Record<string, unknown>,
  trackAuthor?: string,
): { output?: string; error?: string } {
  const { op: name, blockIndex, afterText, afterBlockIndex, term, ...input } = op
  const { editor, mods } = doc
  let at: number | undefined
  if (name === 'insertCitation' || name === 'markIndexEntry') {
    const where = mods.noteOps.noteInsertPos(
      editor.state.doc,
      Number(blockIndex),
      afterText as string | undefined,
    )
    if ('error' in where) return where
    at = where.pos
  } else if (name === 'insertBibliography' || name === 'insertIndex') {
    const where = mods.floating.insertPosition(editor, afterBlockIndex)
    if ('error' in where) return where
    at = where.pos
  }
  const track = editor.storage.trackChanges as { enabled: boolean; author: string }
  const before = { ...track }
  if (trackAuthor) Object.assign(track, { enabled: true, author: trackAuthor })
  try {
    const { references, referenceTools, locale } = mods
    if (name === 'markIndexEntry') {
      if (typeof term !== 'string' || !term.trim()) return { error: 'term must be the entry text' }
      references.insertReferenceIndexMark(editor, term, at!)
      return { output: `Marked the index entry "${term.trim()}".` }
    }
    if (name === 'insertIndex') {
      const error = references.insertReferencesIndex(editor, locale.t, 'en', at)
      return error ? { error: locale.t(error) } : { output: 'Inserted the index.' }
    }
    const tool = referenceTools.REFERENCE_TOOLS.find((t) => t.name === snakeCase(String(name)))!
    const exec = referenceTools.executeReferenceTool(
      editor,
      tool,
      input,
      stores(doc),
      undefined,
      at,
    )
    return exec.isError ? { error: exec.output } : { output: exec.output }
  } finally {
    Object.assign(track, before)
  }
}
