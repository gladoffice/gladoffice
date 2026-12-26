// SPDX-License-Identifier: Apache-2.0
// The References tools of the Docs assistant; the CLI's docs apply runs them as ops.
import type { Editor } from '@tiptap/core'
import type { Block, SourceInfo } from '@gladoffice/docx-engine'
import type { AgentToolDef, ToolExecution } from '@gladoffice/platform'
import { getLang, t } from '../i18n/locale'
import {
  addReferenceSource,
  createReferenceSource,
  insertReferenceCitation,
  insertReferenceIndexMark,
  insertReferencesBibliography,
  insertReferencesIndex,
  SOURCE_TYPES,
  updateReferencesToc,
} from '../editor/references'

const noFields = { type: 'object', properties: {}, additionalProperties: false }
const text = { type: 'string', maxLength: 2048 }
export const REFERENCE_TOOLS = [
  {
    name: 'update_toc',
    description: 'Refresh the first existing table of contents.',
    inputSchema: noFields,
  },
  {
    name: 'list_sources',
    description: 'Read up to 20 citation tags and titles from the source menu.',
    inputSchema: {
      ...noFields,
      properties: {
        offset: {
          type: 'integer',
          minimum: 0,
          maximum: Number.MAX_SAFE_INTEGER,
          description: 'index of the first source listed, default 0',
        },
      },
    },
  },
  {
    name: 'add_source',
    description: 'Create a citation source and return its tag. The default type is Book.',
    inputSchema: {
      ...noFields,
      properties: {
        type: { type: 'string', enum: SOURCE_TYPES.map((s) => s.key) },
        title: text,
        author: text,
        year: { type: 'string', maxLength: 32 },
        publisher: text,
        url: text,
      },
      required: ['title'],
    },
  },
  {
    name: 'insert_citation',
    description: 'Insert a citation at the selection using a tag from list_sources or add_source.',
    inputSchema: {
      ...noFields,
      properties: { tag: text },
      required: ['tag'],
    },
  },
  {
    name: 'insert_bibliography',
    description: 'Insert the bibliography for all current sources at the selection.',
    inputSchema: noFields,
  },
  {
    name: 'mark_index_entry',
    description:
      'Mark an index entry (Word XE field) for a term at the selection, like References › Mark Entry; insert_index lists the marked terms.',
    inputSchema: {
      ...noFields,
      properties: { term: { ...text, description: 'the index entry text' } },
      required: ['term'],
    },
  },
  {
    name: 'insert_index',
    description:
      'Insert the index of every marked term, sorted, at the selection, like References › Insert Index. Page numbers are left for Word, which updates the field when it opens the file.',
    inputSchema: noFields,
  },
] as const satisfies readonly AgentToolDef[]

/** the open file's blocks (update_toc finds the existing field in their XML) and its sources */
export interface ReferenceStores {
  doc: { parsed: { blocks: Block[] } } | null
  sources: SourceInfo[]
  setSources(next: SourceInfo[]): void
  setSourcesDirty(value: boolean): void
}

/** `at` places the insertions (a document position); else the selection */
export function executeReferenceTool(
  editor: Editor,
  tool: (typeof REFERENCE_TOOLS)[number],
  input: Record<string, unknown>,
  file: ReferenceStores,
  headingPages?: () => number[] | null,
  at?: number,
): ToolExecution {
  const name = tool.name
  const fail = (output: string) => ({ isError: true, output, summary: t('aiSumApplyCommands') })
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return fail(`${name} takes a JSON object.`)
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(tool.inputSchema.properties, key))
      return fail(`Unknown field for ${name}: ${key.slice(0, 80)}.`)
    if (key === 'offset') {
      if (!Number.isSafeInteger(value) || Number(value) < 0)
        return fail('offset must be a non-negative integer.')
    } else {
      const limit = key === 'year' ? 32 : text.maxLength
      if (typeof value !== 'string' || value.length > limit)
        return fail(`${key} must be a string of at most ${limit} characters.`)
      if (/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value))
        return fail(`${key} contains a character that cannot be saved in a Word document.`)
    }
  }
  switch (name) {
    case 'list_sources': {
      const offset = Number(input.offset ?? 0)
      const sources = file.sources
        .slice(offset, offset + 20)
        .map(({ tag, title }) => ({ tag: tag.slice(0, 2048), title: title.slice(0, 256) }))
      return {
        output: JSON.stringify({ sources, total: file.sources.length }),
        summary: t('ribbonCitation'),
      }
    }
    case 'add_source': {
      const type = input.type ?? 'Book'
      if (!SOURCE_TYPES.some((s) => s.key === type))
        return fail(`type must be one of ${SOURCE_TYPES.map((s) => s.key).join(', ')}.`)
      const source = createReferenceSource(file.sources, {
        type: String(type),
        title: String(input.title ?? ''),
        author: String(input.author ?? ''),
        year: String(input.year ?? ''),
        publisher: String(input.publisher ?? ''),
        url: String(input.url ?? ''),
      })
      if (!source) return fail('Give the source a title.')
      addReferenceSource(file, source)
      return { output: JSON.stringify({ tag: source.tag }), summary: t('ribbonAddNewSource') }
    }
    case 'insert_citation': {
      const source = file.sources.find((s) => s.tag === input.tag)
      if (!source) return fail('Unknown source tag. Use list_sources or add_source first.')
      insertReferenceCitation(editor, source, at)
      return { output: 'Inserted citation.', summary: t('ribbonCitation') }
    }
    case 'insert_bibliography': {
      const error = insertReferencesBibliography(editor, file.sources, t, at)
      return error
        ? fail(t(error))
        : { output: 'Inserted bibliography.', summary: t('ribbonBibliography') }
    }
    case 'mark_index_entry': {
      const term = String(input.term ?? '')
      if (!term.trim()) return fail('term must be the entry text.')
      insertReferenceIndexMark(editor, term, at ?? editor.state.selection.to)
      return { output: `Marked the index entry "${term.trim()}".`, summary: t('ribbonMarkEntry') }
    }
    case 'insert_index': {
      const error = insertReferencesIndex(editor, t, getLang(), at)
      return error
        ? fail(t(error))
        : { output: 'Inserted the index.', summary: t('ribbonInsertIndex') }
    }
    case 'update_toc': {
      const error = updateReferencesToc(editor, file.doc?.parsed.blocks ?? [], t, headingPages)
      return error
        ? fail(t(error))
        : { output: 'Updated table of contents.', summary: t('ribbonTocUpdate') }
    }
  }
}
