// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { NobodysChange } from '@gladoffice/platform/document-edits'
import { TABLE_TRAILING_SKIP } from '../editor/extensions'
import { TRACK_IGNORE } from '../editor/revisions'
import { NOBODYS } from '../editor/streaming-tail-guard'
import { withHeadingStyles } from './heading-style'
import { blockRangePositions, parseHtmlFragment, type NumIds } from './protocol'

export {
  buildDocWriterRequest,
  countFragmentBlocks,
  DOC_MAX_CHARS,
  extractFragment,
  type AiDocWriter,
  type DocWriteResult,
  type DocWriteSpec,
} from './doc-writer-request'

const DRAFT_TICK_MS = 300

export type WritePosition = { kind: 'whole' } | { kind: 'after'; index: number }

/** meta on every draft transaction: not an edit, not history, not a tracked change */
export const DRAFT_META = 'aiDraft'

/**
 * Live draft of a streaming fragment inside the document. Each tick re-parses
 * the fragment received so far (the HTML parser closes open tags, so a
 * half-received block still renders) and swaps only the blocks that changed.
 * The draft is outside undo history and Track Changes; `finish()` removes it
 * so the caller can land the final fragment through the regular insert path,
 * giving one undo step and normal revision marks.
 */
export class DraftLanding {
  private from: number
  private to: number
  /** the text of the last tick that parsed and rendered */
  private rendered: string | null = null
  private pending: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private follow = true
  private readonly onTransaction = ({ transaction }: { transaction: Transaction }) => {
    if (!transaction.docChanged || transaction.getMeta(DRAFT_META)) return
    this.from = transaction.mapping.map(this.from, 1)
    this.to = Math.max(this.from, transaction.mapping.map(this.to, -1))
  }

  constructor(
    private readonly editor: Editor,
    private readonly numIds: NumIds,
    position: WritePosition,
  ) {
    this.from =
      position.kind === 'after' && position.index >= 0
        ? blockRangePositions(editor, position.index, position.index).to
        : 0
    this.to = this.from
    editor.on('transaction', this.onTransaction)
  }

  /** latest cumulative fragment; rendered on the next tick */
  update(html: string): void {
    if (this.closed) return
    this.pending = html
    if (this.timer === null) this.timer = setTimeout(() => this.flush(), DRAFT_TICK_MS)
  }

  /** the top-level block index the draft sits after (-1 = document start), after any user edits */
  indexBefore(): number {
    const doc = this.editor.state.doc
    let index = -1
    let i = 0
    doc.forEach((node, offset) => {
      if (offset + node.nodeSize <= this.from) index = i
      i++
    })
    return index
  }

  /**
   * Remove the draft; the document is back to what it was around it. Returns the
   * text of the last tick that rendered, so a kept stream whose tail no longer
   * parses (a half-received formula or table) can still land what the user saw.
   */
  finish(): string | null {
    if (this.closed) return this.rendered
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.flush()
    this.closed = true
    this.editor.off('transaction', this.onTransaction)
    if (this.to > this.from && !this.editor.isDestroyed) {
      this.editor.view.dispatch(this.draftTr().delete(this.from, this.to))
    }
    this.to = this.from
    return this.rendered
  }

  /** live top-level blocks inside the draft range, after any user edits */
  private liveNodes(): Array<{ node: ProseMirrorNode; end: number }> {
    const out: Array<{ node: ProseMirrorNode; end: number }> = []
    this.editor.state.doc.forEach((node, offset) => {
      if (offset >= this.from && offset + node.nodeSize <= this.to)
        out.push({ node, end: offset + node.nodeSize })
    })
    return out
  }

  private draftTr(): Transaction {
    return this.editor.state.tr
      .setMeta(DRAFT_META, true)
      .setMeta(NOBODYS, 'live draft' satisfies NobodysChange)
      .setMeta('addToHistory', false)
      .setMeta(TRACK_IGNORE, true)
      .setMeta(TABLE_TRAILING_SKIP, true)
  }

  private flush(): void {
    this.timer = null
    if (this.closed || this.pending === null || this.editor.isDestroyed) return
    const html = this.pending
    this.pending = null
    let next: ProseMirrorNode[]
    try {
      next = withHeadingStyles(this.editor, parseHtmlFragment(html, this.numIds)).map((n) =>
        // no list restarts for a draft: the final fragment sets its numbers when it lands
        this.editor.schema.nodeFromJSON({
          ...n,
          attrs: { ...n.attrs, aiChanged: false, setNumber: null },
        }),
      )
    } catch {
      return // a half-received formula or table is retried on the next tick
    }
    this.rendered = html
    // compare against the live document: a user edit inside the draft changes sizes and drops that block from the kept prefix
    const live = this.liveNodes()
    let keep = 0
    while (keep < live.length && keep < next.length && live[keep]!.node.eq(next[keep]!)) keep++
    if (keep === live.length && keep === next.length) return
    const at = keep > 0 ? live[keep - 1]!.end : this.from
    const wasVisible = this.follow && this.endVisible()
    this.editor.view.dispatch(this.draftTr().replaceWith(at, this.to, next.slice(keep)))
    this.to = at + next.slice(keep).reduce((size, n) => size + n.nodeSize, 0)
    if (wasVisible) this.scrollToEnd()
    else this.follow = false
  }

  private endVisible(): boolean {
    if (this.to === this.from) return true
    try {
      const { top } = this.editor.view.coordsAtPos(this.to - 1)
      return top >= 0 && top <= window.innerHeight
    } catch {
      return true
    }
  }

  private scrollToEnd(): void {
    if (this.to === this.from) return
    try {
      const { node } = this.editor.view.domAtPos(this.to - 1)
      const el = node instanceof Element ? node : node.parentElement
      el?.scrollIntoView?.({ block: 'nearest' })
    } catch {
      /* layout not ready */
    }
  }
}
