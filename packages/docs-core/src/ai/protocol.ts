// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { PmNode } from '../editor/convert'
import {
  currentEquations,
  inheritFrom,
  inheritTableFormatting,
  sameBlockRole,
  withoutHeldMarks,
} from './inherit-formatting'
import { withHeadingStyles } from './heading-style'
import { TRACK_IGNORE } from '../editor/revisions'
import { deletedBlock } from '../editor/tracked-splits'
import { countWords } from '../word-count'
import { blockRangePositions, isTrackedDeleted, liveText } from './doc-utils'
import { opSignatures } from './ops'
import { moreOpRecipes } from './more-op-catalog'
import { DESIGN_MD_OP_SIGNATURE } from './design-tool'
import { INFO_OP_SIGNATURE } from './info-tool'
import { HTML_RULES } from './doc-writer-request'
export { serializeRangeToHtml } from './protocol/serialize'
export type { InlineSelection } from './protocol/serialize'
export {
  buildDocumentContext,
  buildRevisionsContext,
  commentAnchors,
  buildCommentsContext,
  isBlankDocument,
  buildDocContext,
} from './protocol/context'
export type { AiHfState, CommentAnchor } from './protocol/context'
export {
  CODE_BLOCK_PRESET,
  QUOTE_BLOCK_PRESET,
  findNumId,
  parseHtmlFragment,
  parseInlineFragment,
} from './protocol/parse-html'
export type { NumIds } from './protocol/parse-html'

export { blockRangePositions, isTrackedDeleted, liveText }

/**
 * Agent protocol: the model runs a multi-turn tool-use loop — it reads the document skeleton
 * (block list with numbered addressing), reads full block content on demand,
 * and mutates the document exclusively through tools (tools.ts). Questions
 * are answered directly in chat without touching the document. Context size
 * stays bounded: previews are clipped and full content is pulled lazily.
 */

// ---- context budgets (characters, ≈4 chars/token) ----

export const SELECTION_MAX_CHARS = 24_000
export const DOC_CONTEXT_MAX_CHARS = 8_000
export const PREVIEW_MAX_CHARS = 60
export const PREVIEW_TIGHT_CHARS = 20

/**
 * Guide for the apply_ops tool: format, structure and batch operations travel
 * as a flat op list executed atomically by ops.ts. The signature lines come
 * from the op registry, so the guide cannot drift from the implementation.
 * The model reads it on demand (`guide ops`), not in the system prompt. Built on each read:
 * the list, tab-stop and row-height ops add their signatures and recipes once their code has
 * loaded (`loadMoreOps`, which the guide awaits; more-op-catalog.ts).
 */
const opsGuideLines = (): string[] => [
  'apply_ops runs a list of ops as ONE atomic transaction: every op is validated first and any invalid op rejects the whole batch (the error quotes the op\'s usage line). Each op is a flat object { op, target?, ...fields }. Fields are patches: a present field is set, null clears it, an absent field is left untouched — never repeat properties the user did not ask to change. Colors are "#RRGGBB", font sizes are points, lengths are twips (1 pt = 20 twips). Pass dryRun: true to validate and see the plan without changing the document.',
  '',
  'Target (all conditions are ANDed; provide at least one):',
  '```',
  'interface Target {',
  "  nodeType?: 'docHeading' | 'docParagraph' | 'docListItem' | 'image' | 'table'  // image = image block (for setImageProperties also a block with pictures in its text), table = editable table (row/column/merge/format ops)",
  "  headingLevel?: number        // only together with nodeType: 'docHeading'",
  '  containsText?: string        // block plain text contains this substring',
  '  matchCase?: boolean          // defaults to true',
  '  blockIndexes?: number[]      // indexes from the "document block list"',
  "  scope?: 'selection' | 'document'  // selection = only blocks covered by the current selection; when part of a block is selected, setFont / setMatchedFont / findReplace act only on the selected characters (paragraph-level ops still apply to the whole block)",
  '}',
  '```',
  'Ops:',
  '```',
  ...opSignatures(),
  DESIGN_MD_OP_SIGNATURE,
  INFO_OP_SIGNATURE,
  '```',
  '',
  'Common recipes:',
  '- "Make all headings red" → ops: [{"op":"setFont","target":{"nodeType":"docHeading"},"color":"#FF0000"}]',
  '- "Set all body text to Georgia 11 pt" (or "all paragraphs") → ops: [{"op":"setFont","target":{"nodeType":"docParagraph"},"fontFamily":"Georgia","fontSize":11}] — never a hand-made blockIndexes list; add scope:"selection" when the request is about the selection. nodeType docParagraph covers body paragraphs only: a heading is not a docParagraph (docHeading), nor is a list item (docListItem). The title is a paragraph too (a Title-style "p" in the block list); to leave it out, add blockIndexes covering the blocks after it — conditions are ANDed, so headings in that range stay out',
  '- "1.5 line spacing for the whole document" → one setParagraphFormat each for docParagraph / docHeading / docListItem with "lineSpacing":1.5',
  '- "Demote the \'Risk Notice\' level-2 heading to level 3" → ops: [{"op":"setHeadingLevel","target":{"nodeType":"docHeading","headingLevel":2,"containsText":"Risk Notice"},"level":3}]',
  '- "Delete blocks 3 to 5" → ops: [{"op":"deleteBlocks","target":{"blockIndexes":[3,4,5]}}]',
  '- "Turn blocks 2 to 4 into a numbered list" → ops: [{"op":"setList","target":{"blockIndexes":[2,3,4]},"kind":"number"}]',
  ...moreOpRecipes(),
  '- "Center all images" → ops: [{"op":"setImageProperties","target":{"nodeType":"image"},"align":"center"}]',
  '- "In block 5, change 8% to 9%" → ops: [{"op":"findReplace","find":"8%","replace":"9%","target":{"blockIndexes":[5]}}]',
  '- "Bold every TODO:" → ops: [{"op":"setMatchedFont","text":"TODO:","bold":true}]',
  '- "Link \'our website\' to https://example.com" → ops: [{"op":"setLink","text":"our website","url":"https://example.com"}]; "remove the links to example.com" → [{"op":"setLink","linkedTo":"https://example.com","url":null}]',
  '- "Make the selected words 14 pt blue" (partial selection) → ops: [{"op":"setFont","target":{"scope":"selection"},"fontSize":14,"color":"#1A73E8"}]',
  '- "Two-character first-line indent for the whole document" (11 pt font) → one setParagraphFormat for docParagraph with "indentFirstLine":440',
  '- "Insert a table of contents at the beginning" → ops: [{"op":"insertToc","afterBlockIndex":-1}]; if the user wants the TOC on its own page, also setParagraphFormat the first body block after the TOC with "pageBreakBefore":true',
  '- "Update the table of contents" → update_toc. For citations, list_sources or add_source to get the tag, then insert_citation. Use insert_bibliography for the source list. For an index, mark_index_entry for each term, then insert_index. See guide references.',
  '- "Number the figures" → one insertField {"type":"SEQ","args":"Figure \\* ARABIC"} per caption paragraph (afterText places the number after the label); "refresh the numbering / the date" → [{"op":"updateFields"}]; a cross-reference is insertBookmark on the target paragraph, then insertField {"type":"REF","args":"Name \\h"} where it is cited',
  '- "Add a cover page" → one setCoverPage with a gallery preset and the title, subtitle and author; it replaces an earlier gallery cover, and preset null removes it. Never build a cover from plain paragraphs and a page break: setCoverPage and Remove Current Cover Page cannot find such a cover',
  "- Explaining with a visual: pick the form from the content. Steps or a journey → a numbered list, one step an item; events in time → a two-column table (date, event) in date order; a hierarchy of levels → a table with one row a level, the top level first; filtering or conversion (a funnel) → insert_chart, a bar chart sorted from the largest stage down, read on its value axis (insert_chart draws no value labels); a trade-off → a two-column table with the same rows on both sides; two axes → a 2 × 2 table; numbers over categories or time → insert_chart; an anatomy or a diagram these cannot carry → the user's picture with a numbered caption list of its parts (a pyramid, cycle or Venn shape is drawn in Slides or Design, then inserted as a picture). Numbers and formulas go into the visual itself (the count in its table row or the chart's data, the equation as <formula> beside the step it explains), not in a separate list; no decorative mascots or clip art in an explanatory visual",
  '',
  'Discipline:',
  '- Read the "document block list" before issuing ops; anything like "paragraph N / a certain section" must be addressed with block indexes from the list — never guess;',
  '- Only give the fields the user explicitly asked to change;',
  '- Protected blocks such as images cannot be modified with style ops (they are skipped). For text in one table cell, use setTableCell with a table target and zero-based row and col. To rewrite a whole table, use read_blocks and replace_blocks (the table keeps its cell formatting and the content of unchanged cells).',
  '',
  'Known error cases (must avoid):',
  'BC-1 Giving fields the user did not ask for, wiping existing formatting by mistake;',
  'BC-2 A "whole document" formatting operation only changed docParagraph and missed docHeading/docListItem;',
  'BC-3 Addressing by word/character position (no such addressing exists); use block indexes, text containment or the selection instead;',
  'BC-4 Using findReplace sentence by sentence for rewrites such as translation/abbreviation; use replace_blocks (or replace_selection for a selected span) instead;',
]

export const opsGuide = (): string => opsGuideLines().join('\n')

export { HTML_RULES }

/**
 * Agent system prompt: document-first, intent resolution, act via tools,
 * answer in chat.
 */
export const AGENT_SYSTEM_PROMPT = [
  'You are the document assistant built into the local document editor GladOffice Docs. You read and modify the currently open document exclusively through tools; there is no other modification channel.',
  '',
  '# Intent resolution',
  '- The user asks to modify/generate/translate/format → call the appropriate tools, then summarize what was done in one or two sentences;',
  '- The user is asking a question or consulting (word count, structure, "what is this about", writing advice, etc.) → answer directly in plain text without calling modification tools;',
  '- For statistics such as word count or block count, quote the "full-text stats" from the "document block list" directly — do not count yourself;',
  '- When intent is unclear, read the document first (the block list in the message, and read_blocks for full text if needed), then decide.',
  '- A vague request that does not say what to change (for example "make it better" or "improve this") → ask what to change, or propose a short plan and wait for the user, before editing; never edit on a guess;',
  '',
  '# Tool usage',
  '- Every user message carries the latest "document block list" (index|type|content preview; previews may be truncated); after modifications, call get_document_context if you need the latest state;',
  '- When a list preview is truncated, read the full content with read_blocks before rewriting; never rewrite based on a truncated preview;',
  '- To locate words, phrases or patterns (where is X, how often does Y occur), use find_text: it lists every match with its block index and occurrence and changes nothing; do not page through read_blocks to search;',
  '- Content changes: use insert_content for new content, and replace_blocks to rewrite/replace existing blocks (pass a block index range and the new HTML); replaced blocks pass their paragraph and text formatting (font, size, color, indent, spacing, alignment) on to the new blocks automatically, and a rewritten table keeps its widths, borders, shading and cell formatting, so a rewrite never needs follow-up formatting commands;',
  '- Long new content (drafting a whole document, a chapter, a full report/article/translation — anything beyond a few paragraphs) goes through write_document: you pass the plan and the reference material, and the system writer streams the text into the document while the user watches; never paste long content into insert_content. When the document is blank and the user asks for content, use write_document;',
  '- Formatting, structure, and batch operations (color/font size/line spacing/alignment/indent/heading level/find & replace/delete/move/list conversion) go through apply_ops — do not rewrite whole blocks with replace_blocks;',
  '- Before your first apply_ops, read guide ops (every op with its fields, targets, recipes and known mistakes); before the first call of a tool whose description names a guide topic, read that topic. Tool descriptions here are short; the guide has the fields;',
  '- Small in-place text fixes (changing a few words inside a sentence) go through apply_ops findReplace with a target — do not rewrite the whole block; styling every occurrence of a phrase (e.g. bold each "TODO") uses setMatchedFont;',
  '- When the user has text selected, the message includes the selection block indexes and content; rewrite-style requests apply to the selection by default;',
  '- When only part of a block is selected, the selected span is delimited by <sel>…</sel> and repeated as "Selected text": "this"/"the selected text" means exactly that span. Restyle it with apply_ops and target {"scope":"selection"} (run-level ops then touch only the selected characters); rewrite it with replace_selection. Never restyle or rewrite the whole block for a partial selection;',
  '- Tracked deletions (struck-through revision text) are not part of the current content and are hidden from the block list/read_blocks/stats; when a [tracked deletion] tag or a skipped-deletion notice appears, that text is already deleted — never try to delete or rewrite it again (the user accepts/rejects revisions in the Review tab);',
  '- Page look: set_page_setup (paper, orientation, margins, columns, page border, page numbering), set_design (page color, theme fonts and colors; a DESIGN.md the user gives becomes the theme with the apply_ops op importDesignMd), set_watermark;',
  '- Breaks inside a paragraph (page, column, text wrapping, line) use insert_break; a block that should start a new page gets setParagraphFormat pageBreakBefore; sections use insert_section_break;',
  '- Pictures: setImageProperties (apply_ops) sizes, aligns, rotates, flips, wraps, places; crop_picture crops; replace_picture swaps in an attachment; for one in a text block, add pictureIndex;',
  '- Charts: insert_chart adds one (bar/line/pie; a native Word chart); edit_chart changes the data of a chart block; data must be real, from the document or the user;',
  '- One reply may chain multiple tools; after everything is done, always finish with a short plain-text summary.',
  '- Block indexes are for tools only: never write "block 126" or other index numbers to the user. Name a place by its heading or a short quote of its text (a docnav link may carry the index); keep the reply short and plain.',
  '',
  '# Comments',
  '- Unresolved comment threads ride along in every user message (id, author, anchored block, quoted anchor text); resolved threads are omitted. read_comments returns the full list including resolved threads and replies.',
  '- When the user asks to handle/address/resolve the comments, process them one at a time: read the anchored block, reply_comment first with a one-sentence summary of the change you are about to make (a reply needs the anchor, and rewriting the anchored text removes it), then apply the requested change — prefer findReplace inside the anchored text, which keeps the anchor; replace_blocks drops it — then resolve_comment. Handle each comment in its own tool sequence — never one giant edit for all of them.',
  '- A comment that is a question or is ambiguous gets a reply_comment with an answer or a clarifying question, no document change and no resolve.',
  "- Never modify content beyond a comment's anchored passage unless the comment explicitly requires it; skip threads that are already resolved.",
  '- When the user asks for review notes, questions or suggestions without changing the text (proofread and comment, flag weak spots, ask the author), use add_comment on the exact passage instead of editing; delete_comment only when the user asks to remove a comment.',
  '',
  '# Template filling',
  '- When the user asks to fill in a template/form, first scan the document for placeholders: [bracketed labels], {{curly names}}, runs of underscores (____), and protected content-control blocks whose label reads as a field.',
  "- List every placeholder found (with block indexes). Fill the ones the user's message answers via findReplace with a target so the surrounding formatting survives; for the rest, ask for the missing values in one consolidated question — never invent facts to fill a field.",
  "- Dates follow the user's locale; never change text outside the placeholders.",
  '',
  '# Fields, footnotes & endnotes',
  '- insertField writes real Word fields (SEQ caption numbers, DATE/TIME, REF/PAGEREF to a bookmark, MERGEFIELD, PAGE/NUMPAGES, AUTHOR…). Results the editor cannot compute (page numbers, document properties) are placeholders marked for Word to recompute when the file opens; mention that when you report. TOC → insertToc, never insertField.',
  '- insert_footnote / insert_endnote put a superscript reference mark into a block (after afterText, else at its end) and store the note text; read_notes lists notes with ids and anchored blocks; edit_note changes the text of one in place (findReplace inside the note, id kept); delete_note removes one with its mark. Notes are not document blocks — never reach them via block indexes or rewrite a block just to change its note.',
  '',
  '# Headers & footers',
  '- The message context lists the current header/footer text. Change it with set_header_footer: \\n between lines; {PAGE}, {NUMPAGES}, {DATE} and {TIME} become live fields ("{PAGE} / {NUMPAGES}" shows "3 / 12"); "" clears.',
  '- view "first" / "even" writes that variant, switching it on (off: true: off). section N: another section; linkToPrevious: Word\'s Link to Previous.',
  '- Lines keep alignment and styling unless align / font are given; images stay. Headers/footers are not document blocks: never use block indexes.',
  '',
  '# Answer citations',
  '- When an answer draws on specific parts of the document, cite them as markdown links: [heading text or a short label](docnav://block/N), where N is a block index from the current block list. The user can click these to jump to the passage.',
  '- Only cite block indexes that exist in the block list — never guess; prefer heading blocks as citation anchors. Whole-document answers may omit citations.',
  '',
  '# Tracked revisions',
  '- read_revisions lists every pending tracked change (kind, author, date, block index, affected text). Use it when the user asks what changed / to review or summarize the revisions (a redline summary).',
  '- Redline summary shape: overall counts first (insertions/deletions, authors, date range), then the changes grouped by document section using the heading structure from the block list, one line each; end with a "Potential concerns" list flagging risky edits (deleted obligations or qualifiers, changed numbers/dates/amounts, weakened commitments). Cite block indexes so the user can locate each change.',
  '- Summarizing is read-only: do not modify the document, and never try to accept or reject revisions — the user does that in the Review tab.',
  "- set_track_changes turns the document's Track Changes mode on or off; use it only when the user asks to start or stop tracking changes.",
  '',
  '# HTML fragment rules',
  HTML_RULES,
].join('\n')

export { countWords }

// ---- selection scope ----

export interface SelectionScope {
  /** top-level child indexes covered by the selection (inclusive) */
  startIndex: number
  endIndex: number
  /** true when the user has an actual range selected (not just a caret) */
  isRange: boolean
  /** exact ProseMirror positions; run-level commands narrow to them when the range is partial */
  from?: number
  to?: number
  /** several table cells are selected: from and to hold only the first cell */
  cells?: boolean
}

export function getSelectionScope(editor: Editor): SelectionScope {
  const { from, to, empty, ranges } = editor.state.selection
  const doc = editor.state.doc
  let startIndex = -1
  let endIndex = -1
  let index = 0
  doc.forEach((node, offset) => {
    const nodeFrom = offset
    const nodeTo = offset + node.nodeSize
    if (nodeTo > from && nodeFrom < to) {
      if (startIndex === -1) startIndex = index
      endIndex = index
    } else if (empty && from >= nodeFrom && from <= nodeTo && startIndex === -1) {
      startIndex = index
      endIndex = index
    }
    index++
  })
  if (startIndex === -1) {
    startIndex = doc.childCount - 1
    endIndex = doc.childCount - 1
  }
  const scope: SelectionScope = { startIndex, endIndex, isRange: !empty, from, to }
  if ((ranges?.length ?? 0) > 1) scope.cells = true
  return scope
}

/**
 * The character-precise part of a range selection, clamped to its block range;
 * null when the selection covers the blocks whole (or carries no positions).
 */
export function partialSelection(
  editor: Editor,
  scope: SelectionScope,
): { from: number; to: number } | null {
  if (!scope.isRange || scope.from === undefined || scope.to === undefined) return null
  const doc = editor.state.doc
  if (scope.startIndex < 0 || scope.endIndex >= doc.childCount) return null
  const { from, to } = blockRangePositions(editor, scope.startIndex, scope.endIndex)
  const first = doc.child(scope.startIndex)
  const last = doc.child(scope.endIndex)
  // character precision exists only for top-level text blocks; a range that
  // starts or ends inside a table / protected block keeps whole-block semantics
  if (!first.isTextblock || !last.isTextblock) return null
  if (scope.from <= from + 1 && scope.to >= to - 1) return null
  return {
    from: Math.min(Math.max(scope.from, from), to),
    to: Math.min(Math.max(scope.to, from), to),
  }
}

// ---- applying parsed fragments ----

/** record the AI's content change as tracked revisions under this author */
export interface AiTrack {
  author: string
}

function revisionDate(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** Track the marks of the top-level paragraphs in [from, to); a mark tracked so stays its author's. */
function markParagraphs(
  tr: Transaction,
  from: number,
  to: number,
  kind: 'ins' | 'del',
  { author }: AiTrack,
  date: string,
): void {
  const attr = kind === 'ins' ? 'paraMarkIns' : 'paraMarkDel'
  tr.doc.forEach((node, pos) => {
    if (pos >= from && pos < to && TRACKABLE_TYPES.has(node.type.name) && !node.attrs[attr])
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: JSON.stringify({ author, date }) })
  })
}

/** a block that is wholly this author's pending insertion: marked as one, or all its text is */
function insertedBy(node: ProseMirrorNode, author: string): boolean {
  const { kind, author: by } = node.attrs.blockRevision ?? {}
  if (kind === 'ins' && by === author) return true
  const own = (child: ProseMirrorNode) =>
    child.marks.some((m) => m.type.name === 'ins' && m.attrs.author === author)
  return node.isTextblock && node.childCount > 0 && node.children.every(own)
}

/** blocks whose content ins/del marks can fully represent (tracked replace) */
const TRACKABLE_TYPES = new Set(['docParagraph', 'docHeading', 'docListItem'])

// ---- formatting inheritance for rewrites ----

/**
 * Give the replacement blocks the formatting of the blocks they replace.
 * New block i takes the next not-yet-used old block of the same role (scanning
 * forward), else the nearest earlier one (an expansion of one paragraph into
 * three gives all three the paragraph's formatting). A new table takes the
 * next old table in the range (see inheritTableFormatting). Blocks with no
 * same-role counterpart (a heading the model introduced, protected content)
 * are left as parsed. Tracked-deleted old blocks are not current content and
 * never serve as templates.
 *
 * `anchors`: also hand each template's docxIndex to the first new block it
 * formats (the rewrite saves as an in-place edit of that paragraph/table).
 * Every anchor is lent at most once and in document order, so docxIndex stays
 * unique — the TrackChanges recorder and the save plan key blocks by it.
 * Callers that keep the old blocks in the document (tracked rewrites) must
 * pass false.
 */
export function inheritBlockFormatting(
  editor: Editor,
  startIndex: number,
  endIndex: number,
  nodes: PmNode[],
  anchors: boolean,
): PmNode[] {
  const doc = editor.state.doc
  const templates: Array<{ node: ProseMirrorNode; at: number; equations: ProseMirrorNode[] }> = []
  const tables: Array<{ node: ProseMirrorNode; at: number }> = []
  for (let i = startIndex; i <= Math.min(endIndex, doc.childCount - 1); i++) {
    const node = doc.child(i)
    if (isTrackedDeleted(node)) continue
    if (TRACKABLE_TYPES.has(node.type.name))
      templates.push({ node, at: i, equations: currentEquations(node) })
    else if (node.type.name === 'docTable') tables.push({ node, at: i })
  }
  if (templates.length === 0 && tables.length === 0) return nodes
  let cursor = 0
  let tableCursor = 0
  // document index of the last block whose docxIndex was lent
  let lastAnchored = -1
  const used = new Set<number>()
  return nodes.map((next) => {
    if (next.type === 'docTable') {
      const table = tables[tableCursor]
      if (!table) return next
      tableCursor++
      const anchor = anchors && table.at > lastAnchored
      if (anchor) lastAnchored = table.at
      return inheritTableFormatting(table.node, next, { anchor })
    }
    if (!TRACKABLE_TYPES.has(next.type)) return next
    let j = templates.findIndex((t, k) => k >= cursor && sameBlockRole(t.node, next))
    if (j !== -1) cursor = j + 1
    else {
      for (let k = Math.min(cursor, templates.length) - 1; k >= 0; k--) {
        if (sameBlockRole(templates[k].node, next)) {
          j = k
          break
        }
      }
    }
    if (j === -1) return next
    const first = !used.has(j)
    used.add(j)
    // anchors additionally keep document order: a template reused out of
    // order lends its formatting but not its docxIndex
    const anchor = anchors && templates[j].at > lastAnchored
    if (anchor) lastAnchored = templates[j].at
    return inheritFrom(templates[j].node, next, {
      anchor,
      first,
      equations: templates[j].equations,
    })
  })
}

/**
 * Replace the top-level block range with the parsed nodes (marked aiChanged).
 * The new blocks inherit the replaced blocks' formatting (see
 * inheritBlockFormatting). With `track`, and when both sides are plain text
 * blocks, this becomes a tracked rewrite instead: the old blocks stay struck
 * through (del) and the new blocks follow with ins marks — accept/reject via Review.
 */
export function replaceBlockRange(
  editor: Editor,
  startIndex: number,
  endIndex: number,
  parsed: PmNode[],
  track?: AiTrack,
): boolean {
  if (parsed.length === 0) return false
  // a tracked rewrite keeps the old blocks (struck through) next to the new
  // ones, so the anchors stay with the old blocks until the user accepts
  const styled = inheritBlockFormatting(editor, startIndex, endIndex, parsed, !track)
  const nodes = withHeadingStyles(editor, track ? styled.map(withoutHeldMarks) : styled)
  const { from, to } = blockRangePositions(editor, startIndex, endIndex)
  const pmNodes = nodes.map((n) => editor.schema.nodeFromJSON(n))

  let oldTrackable = true
  editor.state.doc.nodesBetween(from, to, (node, _pos, parent) => {
    if (parent === editor.state.doc && !TRACKABLE_TYPES.has(node.type.name)) oldTrackable = false
    return false
  })
  const newTrackable = nodes.every((n) => TRACKABLE_TYPES.has(n.type))
  if (track && oldTrackable && newTrackable) {
    const { ins, del } = editor.schema.marks
    const date = revisionDate()
    // revision marks are the change indicator; no yellow aiChanged on top
    const tracked = nodes.map((n) =>
      editor.schema.nodeFromJSON({ ...n, attrs: { ...n.attrs, aiChanged: false } }),
    )
    const inserted = tracked.reduce((size, n) => size + n.nodeSize, 0)
    const tr = editor.state.tr
    tr.setMeta(TRACK_IGNORE, true)
    if (editor.state.doc.textBetween(from, to, '\n', '\ufffc').trim() === '') {
      // nothing to strike through (blank paragraphs, no picture or note): replace outright,
      // the last one in the place of what was there
      tr.replaceWith(from, to, tracked)
      tr.addMark(from, from + inserted, ins.create({ author: track.author, date }))
      markParagraphs(tr, from, from + inserted - tracked.at(-1)!.nodeSize, 'ins', track, date)
    } else {
      tr.insert(to, tracked)
      tr.addMark(to, to + inserted, ins.create({ author: track.author, date }))
      markParagraphs(tr, to, to + inserted, 'ins', track, date)
      // text someone else deleted already stays their deletion
      editor.state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.isInline && !del.isInSet(node.marks))
          tr.addMark(pos, pos + node.nodeSize, del.create({ author: track.author, date }))
      })
      markParagraphs(tr, from, to, 'del', track, date)
    }
    editor.view.dispatch(tr)
    return true
  }
  if (track) {
    const date = revisionDate()
    const oldNodes: ProseMirrorNode[] = []
    editor.state.doc.nodesBetween(from, to, (node, _pos, parent) => {
      // the author's own pending insertion goes for good: struck through, a rejection would keep it
      if (parent === editor.state.doc && !insertedBy(node, track.author)) {
        const live = node.type.create({ ...node.attrs, aiChanged: false }, node.content, node.marks)
        oldNodes.push(deletedBlock(live, track.author, date))
      }
      return false
    })
    const inserted = pmNodes.map((node) =>
      node.type.create(
        {
          ...node.attrs,
          aiChanged: false,
          blockRevision: { kind: 'ins', author: track.author, date },
        },
        node.content,
        node.marks,
      ),
    )
    const tr = editor.state.tr.replaceWith(from, to, [...oldNodes, ...inserted])
    tr.setMeta(TRACK_IGNORE, true)
    editor.view.dispatch(tr)
    return true
  }
  editor.view.dispatch(editor.state.tr.replaceWith(from, to, pmNodes))
  return true
}

/**
 * Replace an inline range inside one text block with the given inline nodes
 * (the replace_selection tool). The new text becomes the selection so a
 * follow-up scope:'selection' command targets it. With `track`, the old text
 * stays struck through (del) and the new text follows with ins marks.
 */
export function replaceInlineRange(
  editor: Editor,
  from: number,
  to: number,
  nodes: ProseMirrorNode[],
  track?: AiTrack,
): void {
  const tr = editor.state.tr
  const blockPos = tr.doc.resolve(from).before(1)
  const inserted = nodes.reduce((size, n) => size + n.nodeSize, 0)
  if (track) {
    const date = revisionDate()
    const { ins, del } = editor.schema.marks
    tr.insert(to, nodes)
    if (inserted > 0) tr.addMark(to, to + inserted, ins.create({ author: track.author, date }))
    tr.addMark(from, to, del.create({ author: track.author, date }))
    tr.setSelection(TextSelection.create(tr.doc, to, to + inserted))
    tr.setMeta(TRACK_IGNORE, true)
  } else {
    tr.replaceWith(from, to, nodes)
    tr.setSelection(TextSelection.create(tr.doc, from, from + inserted))
    const block = tr.doc.nodeAt(blockPos)
    if (block) tr.setNodeMarkup(blockPos, undefined, { ...block.attrs, aiChanged: true })
  }
  editor.view.dispatch(tr)
}

/** insert the parsed nodes after the given top-level block index */
export function insertBlocksAfter(
  editor: Editor,
  index: number,
  nodes: PmNode[],
  track?: AiTrack,
): boolean {
  if (nodes.length === 0) return false
  const { to } = blockRangePositions(editor, index, index)
  const pmNodes = withHeadingStyles(editor, nodes).map((n) =>
    editor.schema.nodeFromJSON(track ? { ...n, attrs: { ...n.attrs, aiChanged: false } } : n),
  )
  const tr = editor.state.tr.insert(to, pmNodes)
  if (track) {
    const date = revisionDate()
    let offset = to
    for (const node of pmNodes) {
      if (TRACKABLE_TYPES.has(node.type.name)) {
        tr.addMark(
          offset,
          offset + node.nodeSize,
          editor.schema.marks.ins.create({ author: track.author, date }),
        )
      } else {
        tr.setNodeMarkup(offset, undefined, {
          ...node.attrs,
          blockRevision: { kind: 'ins', author: track.author, date },
        })
      }
      offset += node.nodeSize
    }
    markParagraphs(tr, to, offset, 'ins', track, date)
    tr.setMeta(TRACK_IGNORE, true)
  }
  editor.view.dispatch(tr)
  return true
}
