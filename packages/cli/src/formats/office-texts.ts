// SPDX-License-Identifier: Apache-2.0
// A Word or PowerPoint file's texts for a translation by an outside agent
// (docs/spec/translate-document.md, Outside agents): `read --texts` and the op writeTexts.
import { listedTexts } from '@gladoffice/i18n/translate-texts'
import { officeTexts, writeOfficeTexts } from '@gladoffice/docs-core/office-texts'
import { signatureFromSchema, type JsonSchema, type OpEntry } from '../op-catalog'
import { DOC_INFO_OP } from './doc-info'

export const TEXTS_OP = 'writeTexts'
export const TEXTS_FIELDS = ['texts', 'lang']

const schema: JsonSchema = {
  type: 'object',
  properties: {
    op: { const: TEXTS_OP },
    texts: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description: 'id to text, as `read --texts` (MCP: texts) gives them',
    },
    lang: { type: 'string', description: 'their language, such as fr: sets the direction' },
  },
  required: ['op', ...TEXTS_FIELDS],
}

export const writeTextsEntry = (group: string): OpEntry => ({
  op: TEXTS_OP,
  group,
  signature: signatureFromSchema(schema),
  note: `Write a translation of the texts that a read with texts gives: every <n>…</n> and <n/> mark exactly once, moved with its words. Alone in its batch (${DOC_INFO_OP} may join it), never tracked; the ids are those of the file as it is now`,
  schema,
  target: 'none',
})

/** What `read --texts` gives instead of the structure; `page`: only that slide, from 0. */
export async function readTexts(
  bytes: Uint8Array,
  kind: 'docx' | 'pptx',
  page?: number,
): Promise<Record<string, unknown> & { texts: unknown[] }> {
  const { texts, controls } = await officeTexts(bytes, kind)
  const notCovered = [
    'chart categories and series names',
    ...(controls ? ['content controls that stand in a line, are locked or show data'] : []),
  ]
  return {
    texts: listedTexts(page === undefined ? texts : texts.filter((text) => text.page === page + 1)),
    notCovered,
  }
}

/** The file with the texts of `op`, one of the batch `ops`, or why it is refused. */
export async function writtenTexts(
  bytes: Uint8Array,
  kind: 'docx' | 'pptx',
  op: Record<string, unknown>,
  ops: readonly { op?: unknown }[],
): Promise<{ bytes: Uint8Array } | { error: string }> {
  const { texts, lang } = op
  if (
    !texts ||
    typeof texts !== 'object' ||
    Array.isArray(texts) ||
    Object.values(texts).some((text) => typeof text !== 'string')
  )
    return { error: 'texts must be an object of id to text' }
  if (typeof lang !== 'string' || !/^[a-z]{2,3}(-[\w-]+)?$/i.test(lang))
    return { error: 'lang must be a language code such as fr or zh-TW' }
  if (ops.some((other) => other !== op && other.op !== DOC_INFO_OP))
    return { error: `${TEXTS_OP} goes alone in its batch (only ${DOC_INFO_OP} may join it)` }
  try {
    return { bytes: await writeOfficeTexts(bytes, kind, texts as Record<string, string>, lang) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
