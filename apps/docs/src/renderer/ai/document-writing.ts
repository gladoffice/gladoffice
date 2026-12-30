// SPDX-License-Identifier: Apache-2.0
/**
 * What an assistant's writing needs of the open document, loaded with the agent surface: the
 * mount, which Docs opens with, imports none of it (docs-shared-agent.md, Browser adapter mount).
 */
import type { Editor } from '@tiptap/core'
import { DraftLanding } from '@gladoffice/docs-core/ai/doc-writer'
import { findNumId, type NumIds } from '@gladoffice/docs-core/ai/protocol'
import { resolveWritePosition } from '@gladoffice/docs-core/ai/tools/tool-helpers'
import {
  BLANK_BULLET_NUM_ID,
  BLANK_ORDERED_NUM_ID,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'

/** The lists a new list item joins: the document's own, else a blank document's. */
export function documentNumIds(doc: { parsed: ParsedDocFull; isBlank?: boolean } | null): NumIds {
  const blocks = doc?.parsed.blocks ?? []
  return {
    bullet: findNumId(blocks, 'bullet') ?? (doc?.isBlank ? BLANK_BULLET_NUM_ID : null),
    ordered: findNumId(blocks, 'ordered') ?? (doc?.isBlank ? BLANK_ORDERED_NUM_ID : null),
  }
}

/** The live draft of a write_document call where its input puts it, or why it cannot go there. */
export function openDraft(
  editor: Editor,
  input: Record<string, unknown>,
  numIds: NumIds,
): DraftLanding | { error: string } {
  const at = resolveWritePosition(editor, input)
  return 'error' in at ? at : new DraftLanding(editor, numIds, at.position)
}
