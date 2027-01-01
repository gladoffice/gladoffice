// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { CommentInfo } from '@gladoffice/docx-engine'
import type { RevisionRange } from '../../editor/revisions'
import { headingLevelOf, writtenLevel } from '../../editor/headings'
import { countWords } from '@gladoffice/tools-core/word-count'
import { smartArtOutline } from '../../editor/smartart'
import { diagramOfAttrs } from '../../editor/smartart-attrs'
import { blockNumber } from '../block-numbers'
import { isTrackedDeleted, liveText } from '../doc-utils'
import { runPicturesIn } from '../../editor/run-picture'
import { pageSetupContextLines, type AiSectionState } from '../page-setup'
import { listRevisionEntries } from '../revision-ops'
import {
  SELECTION_MAX_CHARS,
  DOC_CONTEXT_MAX_CHARS,
  PREVIEW_MAX_CHARS,
  PREVIEW_TIGHT_CHARS,
  type SelectionScope,
  getSelectionScope,
  partialSelection,
} from '../protocol'
import { serializeRangeToHtml } from './serialize'

// ---- document context + layered request builders ----

/** Header/footer snapshot for the AI context; texts use {PAGE}/{NUMPAGES} tokens, null = variant off */
export interface AiHfState {
  header: string
  footer: string
  headerFirst: string | null
  footerFirst: string | null
  headerEven: string | null
  footerEven: string | null
  titlePg: boolean
  evenOddHf: boolean
  multiSection: boolean
}

function hfContextLines(hf: AiHfState): string[] {
  const fmt = (v: string) => (v ? `"${clip(v.replace(/\n/g, '\\n'), 160)}"` : '(empty)')
  const lines = [
    'Headers & footers ({PAGE}/{NUMPAGES} are live page-number fields; change with set_header_footer):',
    `- header: ${fmt(hf.header)} | footer: ${fmt(hf.footer)}`,
  ]
  if (hf.titlePg) {
    lines.push(
      `- first-page variant: header ${fmt(hf.headerFirst ?? '')} | footer ${fmt(hf.footerFirst ?? '')}`,
    )
  }
  if (hf.evenOddHf) {
    lines.push(
      `- even-page variant: header ${fmt(hf.headerEven ?? '')} | footer ${fmt(hf.footerEven ?? '')}`,
    )
  }
  if (hf.multiSection) {
    lines.push(
      "- the document has multiple sections: shown are the first section's header and the last one's footer; set_header_footer section N writes another (a section without its own inherits the previous one's, Word's Link to Previous)",
    )
  }
  return lines
}

interface ContextEntry {
  index: number
  type: string
  preview: string
  isHeading: boolean
  deleted: boolean
}

/**
 * Numbered structure snapshot for command-mode addressing: one line per
 * top-level block. Block numbers MUST equal the live PM doc order at execution
 * time, so this is rebuilt per request and never cached.
 */
export function buildDocumentContext(
  editor: Editor,
  scope?: SelectionScope,
  hf?: AiHfState,
): string {
  const entries: ContextEntry[] = []
  let fullText = ''
  let hasPendingDeletions = false
  const styles = editor.storage.listNumbering?.styles
  const doc = editor.state.doc
  doc.forEach((node, _offset, at) => {
    const index = blockNumber(doc, at)
    let type: string
    let preview: string
    let isHeading = false
    let deleted: boolean
    if (node.type.name === 'docProtected') {
      // protected blocks can only be block-level deletions (blockRevision)
      deleted = isTrackedDeleted(node)
      type = String(node.attrs.label || node.attrs.blockType || 'protected')
      preview = String(node.attrs.previewText ?? '')
      const diagram = diagramOfAttrs(node.attrs)
      // the outline names the node ids edit_smart_art takes; Word's drawing text does not
      if (diagram) preview = smartArtOutline(diagram)
      // A picture carries no text of its own: an empty preview reads as "this
      // content is invisible to me", so name the way to actually see it.
      if (node.attrs.blockType === 'image' && !preview) {
        preview = `(picture, no text — use analyze_media with blockIndex ${index} to see it)`
      }
      if (deleted) hasPendingDeletions = true
      else fullText += node.textContent
    } else {
      deleted = isTrackedDeleted(node)
      const live = liveText(node)
      // deleted blocks show their struck text so the model can talk about the
      // revision, but that text never counts as current content
      preview = deleted ? node.textContent : live
      const pictures = runPicturesIn(node, 0).length
      if (pictures)
        preview = `(${pictures} picture(s) in the text: pictureIndex 0-${pictures - 1}) ${preview}`
      if (!deleted) fullText += live
      if (deleted || live !== node.textContent) hasPendingDeletions = true
      const level = headingLevelOf(node.type.name, node.attrs, styles)
      if (level) {
        type = `h${writtenLevel(level)}`
        isHeading = true
      } else if (node.type.name === 'docListItem') {
        type = 'li'
      } else if (node.type.name === 'docTable') {
        type = 'table'
      } else {
        type = 'p'
      }
    }
    entries.push({ index, type, preview: preview.replace(/\s+/g, ' ').trim(), isHeading, deleted })
  })

  const render = (bodyMax: number) =>
    entries.map((e) => {
      const body = clip(e.preview, e.isHeading ? PREVIEW_MAX_CHARS : bodyMax)
      return `${e.index}|${e.type}|${e.deleted ? '[tracked deletion] ' : ''}${body}`
    })
  let lines = render(PREVIEW_MAX_CHARS)
  if (lines.join('\n').length > DOC_CONTEXT_MAX_CHARS) lines = render(PREVIEW_TIGHT_CHARS)
  if (lines.join('\n').length > DOC_CONTEXT_MAX_CHARS) {
    // keep both ends (numbering must stay verifiable), elide the middle
    let dropStart = Math.floor(lines.length / 3)
    let dropEnd = lines.length - Math.floor(lines.length / 3)
    while (
      dropStart > 1 &&
      dropEnd < lines.length - 1 &&
      [...lines.slice(0, dropStart), ...lines.slice(dropEnd)].join('\n').length >
        DOC_CONTEXT_MAX_CHARS
    ) {
      dropStart = Math.max(1, dropStart - 10)
      dropEnd = Math.min(lines.length - 1, dropEnd + 10)
    }
    lines = [
      ...lines.slice(0, dropStart),
      `…(${dropEnd - dropStart} blocks elided here; read_blocks ${entries[dropStart]!.index}-${entries[dropEnd - 1]!.index} reads them, find_text finds their indexes)…`,
      ...lines.slice(dropEnd),
    ]
  }

  scope ??= getSelectionScope(editor)
  const partialNote = partialSelection(editor, scope)
    ? ' (part of the text only — see the <sel> markers in the selected content)'
    : ''
  const start = blockNumber(doc, scope.startIndex)
  const end = blockNumber(doc, scope.endIndex)
  const selLine = scope.isRange
    ? start === end
      ? `Current selection: block ${start}${partialNote}`
      : `Current selection: blocks ${start}-${end}${partialNote}`
    : `No selection; cursor is in block ${start}`

  // authoritative stats for answer mode (previews above may be clipped)
  const statsLine = `Full-text stats: words ${countWords(fullText)}, characters (no spaces) ${
    fullText.replace(/\s/g, '').length
  }, characters (with spaces) ${fullText.length}`

  return [
    `The document has ${entries.length} blocks, listed below (index|type|content preview):`,
    ...lines,
    statsLine,
    ...(hasPendingDeletions
      ? [
          'Tracked changes: blocks tagged [tracked deletion] and struck-through text inside other blocks are pending deletion revisions — that text is already deleted, is excluded from stats/read_blocks, and must never be deleted or rewritten again; the user accepts/rejects revisions in the Review tab.',
        ]
      : []),
    ...(hf ? hfContextLines(hf) : []),
    selLine,
  ].join('\n')
}

export function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '…' : text
}

// ---- tracked revisions context ----

const REVISIONS_CONTEXT_MAX = 200

const REVISION_KIND_LABEL: Record<RevisionRange['kind'], string> = {
  ins: 'inserted',
  del: 'deleted',
  // ins+del marks on the same text: added while tracking, then deleted —
  // never part of the base document; both accept and reject remove it
  both: 'inserted then deleted (not in the base document)',
  pPrChange: 'paragraph formatting changed',
  tablePrChange: 'table, row or cell properties changed',
  rPrChange: 'text formatting changed',
  moveFrom: 'moved away',
  moveTo: 'moved here',
  rowIns: 'table row inserted',
  rowDel: 'table row deleted',
  cellIns: 'table cell inserted',
  cellDel: 'table cell deleted',
  blockIns: 'block inserted',
  blockDel: 'block deleted',
}

/** flat listing of every pending tracked change; backs the read_revisions tool */
export function buildRevisionsContext(editor: Editor): string {
  const revisions = listRevisionEntries(editor.state.doc)
  if (revisions.length === 0) return '(the document has no tracked revisions)'
  const shown = revisions.slice(0, REVISIONS_CONTEXT_MAX)
  const lines = shown.map((rev) => {
    const date = rev.date ? ` on ${rev.date.slice(0, 10)}` : ''
    const excerpt = rev.text ? `: "${clip(rev.text, 200)}"` : ''
    const change = rev.change ? ` (${rev.change})` : ''
    return `- ${rev.id} | block ${blockNumber(editor.state.doc, rev.blockIndex)} | ${REVISION_KIND_LABEL[rev.kind]} by ${rev.author || 'unknown'}${date}${change}${excerpt}`
  })
  const header = `Tracked revisions (${revisions.length} pending; deleted text shows what will disappear on accept):`
  const overflow =
    revisions.length > shown.length
      ? [`…and ${revisions.length - shown.length} more revision(s) not listed.`]
      : []
  return [header, ...lines, ...overflow].join('\n')
}

// ---- comments context ----

export interface CommentAnchor {
  blockIndex: number
  excerpt: string
}

/** anchored block + anchor text per comment id (text marks first, block-attr ranges as fallback) */
export function commentAnchors(editor: Editor): Map<string, CommentAnchor> {
  const found = new Map<string, { blockIndex: number; text: string }>()
  let index = 0
  editor.state.doc.forEach((block) => {
    block.descendants((node) => {
      if (!node.isInline) return
      const mark = node.marks.find((m) => m.type.name === 'comment')
      if (!mark) return
      for (const id of String(mark.attrs.ids ?? '')
        .split(' ')
        .filter(Boolean)) {
        const entry = found.get(id) ?? { blockIndex: index, text: '' }
        entry.text += node.text ?? ''
        found.set(id, entry)
      }
    })
    for (const id of [...(block.attrs.commentStarts ?? []), ...(block.attrs.commentEnds ?? [])]) {
      if (!found.has(id)) found.set(id, { blockIndex: index, text: block.textContent })
    }
    index++
  })
  const anchors = new Map<string, CommentAnchor>()
  for (const [id, entry] of found) {
    anchors.set(id, {
      blockIndex: entry.blockIndex,
      excerpt: clip(entry.text.replace(/\s+/g, ' ').trim(), 80),
    })
  }
  return anchors
}

const COMMENTS_CONTEXT_MAX = 20

/**
 * Unresolved comment threads for the per-turn context (roots with their
 * replies, anchored block indexes included). `all` additionally lists
 * resolved threads — that variant backs the read_comments tool.
 */
export function buildCommentsContext(editor: Editor, comments: CommentInfo[], all = false): string {
  const anchors = commentAnchors(editor)
  const roots = comments.filter((c) => !c.parentId && (all || c.done !== true))
  if (roots.length === 0) return all ? '(the document has no comments)' : ''
  const shown = all ? roots : roots.slice(0, COMMENTS_CONTEXT_MAX)
  const lines: string[] = [
    all
      ? 'All comment threads (including resolved):'
      : 'Unresolved comments (address with reply_comment / resolve_comment by id):',
  ]
  for (const root of shown) {
    const anchor = anchors.get(root.id)
    const where = anchor
      ? `block ${blockNumber(editor.state.doc, anchor.blockIndex)}, anchored text "${anchor.excerpt}"`
      : 'anchor missing'
    const state = all && root.done === true ? ' [resolved]' : ''
    lines.push(`- id ${root.id} by ${root.author} (${where})${state}: ${clip(root.text, 300)}`)
    for (const reply of comments.filter((c) => c.parentId === root.id)) {
      lines.push(`  - reply id ${reply.id} by ${reply.author}: ${clip(reply.text, 300)}`)
    }
  }
  if (!all && roots.length > shown.length) {
    lines.push(
      `…and ${roots.length - shown.length} more unresolved thread(s); use read_comments for the full list.`,
    )
  }
  return lines.join('\n')
}

/** Blank = exactly one empty paragraph; a textContent check would misread image/chart-only documents as blank. */
export function isBlankDocument(editor: Editor): boolean {
  const doc = editor.state.doc
  if (doc.childCount !== 1) return false
  const first = doc.child(0)
  return first.type.name === 'docParagraph' && first.content.size === 0
}

/**
 * Per-turn context: fresh document skeleton + selection fragment injected
 * as a selection chip. Passing `scope` freezes the selection the prompt
 * describes, so tools can later act on the same range the model saw.
 */
export function buildDocContext(
  editor: Editor,
  scope?: SelectionScope,
  comments?: CommentInfo[],
  hf?: AiHfState,
  sections?: AiSectionState[],
): string {
  const isEmptyDoc = isBlankDocument(editor)
  scope ??= getSelectionScope(editor)
  const partial = partialSelection(editor, scope)
  const { doc } = editor.state
  const selected = `blocks ${blockNumber(doc, scope.startIndex)}-${blockNumber(doc, scope.endIndex)}`
  const selectionHtml = scope.isRange
    ? clip(
        serializeRangeToHtml(editor, scope.startIndex, scope.endIndex, partial),
        SELECTION_MAX_CHARS,
      )
    : ''
  const selectedText = partial
    ? editor.state.doc.textBetween(partial.from, partial.to, '\n', ' ')
    : ''
  const selectionLines = partial
    ? [
        `Content selected by the user (${selected}; ONLY the span inside <sel>…</sel> is selected, the rest of these blocks is shown for context):`,
        selectionHtml,
        `Selected text (${selectedText.length} characters): "${clip(selectedText, 1000)}"`,
      ]
    : [`Content selected by the user (${selected}):`, selectionHtml]
  return [
    isEmptyDoc
      ? 'The document is currently blank.'
      : `Document block list:\n${buildDocumentContext(editor, scope, hf)}`,
    // a blank body can still carry headers/footers (template setup): keep them visible
    isEmptyDoc && hf ? hfContextLines(hf).join('\n') : '',
    sections ? pageSetupContextLines(sections, doc).join('\n') : '',
    selectionHtml ? selectionLines.join('\n') : '',
    comments && comments.length > 0 ? buildCommentsContext(editor, comments) : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}
