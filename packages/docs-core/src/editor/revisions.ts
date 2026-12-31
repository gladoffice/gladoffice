// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word revisions (track changes) support for the TipTap editor.
 *
 * - TrackChangesExtension records edits as ins / del marks while enabled
 *   (Word: Review → Track Changes).
 * - collectRevisions / accept* / reject* implement Accept/Reject Changes.
 *
 * Semantics of a text range carrying BOTH marks (inserted while tracking,
 * then deleted while tracking): the text never existed in the base document,
 * so Accept All and Reject All both remove it.
 */
import { Extension, type Editor } from '@tiptap/core'
import type { RevisionInfo } from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import { CellSelection } from '@tiptap/pm/tables'
import { NodeSelection, Plugin, PluginKey, type Selection, TextSelection } from '@tiptap/pm/state'
import { wordNow } from '@gladoffice/platform/wall-time'
import { t } from '../i18n/locale'
import { nestedReview } from './nested-review'
import { recordable, withoutReopened, recordChanges, type TrackedEdit } from './record-changes'
import {
  endWaits,
  isIgnored,
  isParagraph,
  markRevision,
  outlivesRow,
  type RevisionRange,
  takesFormat,
  TRACK_IGNORE,
  waitingMark,
} from './revision-fields'
import { applyRevisions } from './settle-revisions'
import { graphemes } from './word-range'

export {
  PARAGRAPH_FORMAT_FIELDS,
  TEXT_STYLE_FIELDS,
  TRACK_IGNORE,
  type RevisionRange,
} from './revision-fields'
export { applyRevisions, hasWayBack, withWholeSplits } from './settle-revisions'

/** runs `edit`; with `track`, it is recorded under that author, whether or not the user's edits are */
export function withTrackRecorder<T>(
  editor: Editor,
  track: { author: string } | null | undefined,
  edit: () => T,
): T {
  const storage = editor.storage.trackChanges as { enabled: boolean; author: string } | undefined
  if (!track || !storage) return edit()
  const { enabled, author } = storage
  Object.assign(storage, { enabled: true, author: track.author })
  try {
    return edit()
  } finally {
    Object.assign(storage, { enabled, author })
  }
}

/**
 * The tracked changes in document order. One author's changes of one kind that touch are one: a
 * range goes past the closing token of each paragraph whose mark is changed with the text.
 */
export function collectRevisions(doc: PmNode): RevisionRange[] {
  const out: RevisionRange[] = []

  // Table row / cell revisions (trPr w:ins/w:del, tcPr w:cellIns/w:cellDel).
  // Text ins/del marks inside such a row/cell belong to the same revision and
  // are suppressed in the text pass (Word: one revision per inserted/deleted row).
  const tableRevs: RevisionRange[] = []
  const suppressed: Array<{ from: number; to: number; kind: 'ins' | 'del'; author: string }> = []
  doc.forEach((node, pos) => {
    const revision = node.attrs?.blockRevision as {
      kind?: 'ins' | 'del'
      author?: string
      date?: string
    } | null
    if (!revision?.kind) return
    out.push({
      from: pos,
      to: pos + node.nodeSize,
      kind: revision.kind === 'ins' ? 'blockIns' : 'blockDel',
      author: revision.author ?? '',
      ...(revision.date ? { date: revision.date } : {}),
    })
    const { kind, author = '' } = revision
    suppressed.push({ from: pos, to: pos + node.nodeSize, kind, author })
  })
  doc.descendants((node, pos, parent, index) => {
    const name = node.type.name
    if (name === 'docNestedTable')
      nestedReview.changes
        ?.nestedChanges(node.attrs.model)
        .forEach(({ text, name, ...change }, index) =>
          out.push({ ...change, from: pos, to: pos + 1, nested: { index, text, name } }),
        )
    if (name !== 'docTableRow' && name !== 'docTableCell' && name !== 'docTableHeader') return
    const isRow = name === 'docTableRow'
    const rev = (isRow ? node.attrs?.rowRevision : node.attrs?.cellRevision) as {
      kind?: 'ins' | 'del'
      author?: string
      date?: string
    } | null
    if (!rev?.kind) return
    tableRevs.push({
      from: pos,
      to: pos + node.nodeSize,
      kind: isRow
        ? rev.kind === 'ins'
          ? 'rowIns'
          : 'rowDel'
        : rev.kind === 'ins'
          ? 'cellIns'
          : 'cellDel',
      author: rev.author ?? '',
      ...(rev.date ? { date: rev.date } : {}),
    })
    const { kind, author = '' } = rev
    const add = (from: number, { nodeSize }: PmNode) =>
      suppressed.push({ from, to: from + nodeSize, kind, author })
    const goesOn = (cell: PmNode) => outlivesRow(parent!, index, cell)
    if (!isRow || !node.children.some(goesOn)) add(pos, node)
    else node.forEach((cell, offset) => goesOn(cell) || add(pos + 1 + offset, cell))
  })
  // inserted text deleted inside such a block is a change of its own: settling one leaves the other
  const isSuppressed = (pos: number, kind: 'ins' | 'del' | 'both', author: string) =>
    suppressed.some((s) => pos >= s.from && pos < s.to && s.kind === kind && s.author === author)

  // First pass: collect paragraph revisions at any depth, including table cells.
  doc.descendants((node, pos) => {
    if (node.attrs.prChange) {
      const { author, date } = node.attrs.prChange as RevisionInfo
      out.push({ from: pos, to: pos + node.nodeSize, kind: 'tablePrChange', author, date })
    }
    if (!isParagraph(node)) return
    const pPrChange = node.attrs?.pPrChange as string | null
    if (pPrChange) {
      let author = ''
      let date: string | undefined
      try {
        const parsed = JSON.parse(pPrChange)
        author = parsed?.author ?? ''
        date = parsed?.date
      } catch {
        /* ignore */
      }
      out.push({
        from: pos,
        to: pos + node.nodeSize,
        kind: 'pPrChange',
        author,
        ...(date ? { date } : {}),
      })
    }
  })

  // Second pass: what stands in the text, and each paragraph's mark after it
  /** where the paragraph opens whose content is being read */
  let opens = 0
  /** the last of each kind: a format change stands beside the insertion or deletion of its text */
  const last: Partial<Record<RevisionRange['kind'], RevisionRange>> = {}
  const moves = new Map<string, RevisionRange[]>()
  const add = (
    from: number,
    to: number,
    kind: RevisionRange['kind'],
    by: RevisionInfo,
    insertedBy?: string,
  ) => {
    const author = String(by.author ?? '')
    const prev = last[kind]
    const touches = prev?.to === from || (from === opens + 1 && prev?.to === opens)
    const move = kind === 'moveFrom' || kind === 'moveTo' ? by.move : undefined
    // Word leaves the name off the paragraph mark after the moved text.
    if (
      prev &&
      touches &&
      prev.author === author &&
      prev.insertedBy === insertedBy &&
      (prev.move === move || move === '')
    ) {
      prev.to = to
      return
    }
    const range: RevisionRange = { from, to, kind, author, insertedBy, move }
    if (by.date) range.date = String(by.date)
    out.push(range)
    last[kind] = range
    if (move && author) {
      const key = JSON.stringify([author, move])
      const group = moves.get(key) ?? []
      group.push(range)
      moves.set(key, group)
    }
  }
  const addContent = (from: number, to: number, ins?: RevisionInfo, del?: RevisionInfo) => {
    const kind = ins && del ? 'both' : ins ? 'ins' : 'del'
    const by = (del ?? ins)!
    if (isSuppressed(from, kind, by.author ?? '')) return
    add(
      from,
      to,
      by.move != null && kind !== 'both' ? (del ? 'moveFrom' : 'moveTo') : kind,
      by,
      kind === 'both' ? (ins!.author ?? '') : undefined,
    )
  }
  doc.descendants((block, start) => {
    if (!block.isTextblock) return
    opens = start
    block.descendants((node, offset) => {
      const pos = start + 1 + offset
      const info = (name: string) =>
        node.marks.find((m) => m.type.name === name)?.attrs as RevisionInfo | undefined
      const [ins, del, rpr] = [info('ins'), info('del'), info('rprChange')]
      if (ins || del) addContent(pos, pos + node.nodeSize, ins, del)
      if (rpr && takesFormat(node)) add(pos, pos + node.nodeSize, 'rPrChange', rpr)
    })
    if (waitingMark(block)) return
    const [ins, del] = [markRevision(block, 'ins'), markRevision(block, 'del')]
    const end = start + block.nodeSize
    if (ins || del) addContent(end - 1, end, ins ?? undefined, del ?? undefined)
  })
  for (const group of moves.values()) {
    const [a, b, extra] = group
    if (!a || !b || extra || a.kind === b.kind) continue
    ;[a.partner, b.partner] = [{ ...b }, { ...a }]
  }
  out.push(...tableRevs)
  return out.sort((a, b) => a.from - b.from)
}

/** the number of changes Accept All takes in */
export const revisionCount = (doc: PmNode): number => collectRevisions(doc).length

export function acceptAllRevisions(editor: Editor): void {
  applyRevisions(editor, collectRevisions(editor.state.doc), 'accept', true)
}

export function rejectAllRevisions(editor: Editor): void {
  applyRevisions(editor, collectRevisions(editor.state.doc), 'reject', true)
}

export function revisionBy(r: RevisionRange, author: string): RevisionRange | undefined {
  const matches = (name: string) => (name || 'unknown').toLowerCase() === author.toLowerCase()
  if (matches(r.author)) return r
  if (r.insertedBy !== undefined && matches(r.insertedBy))
    return { ...r, kind: 'ins', author: r.insertedBy }
}

/** accept / reject only the revisions of one author (e.g. the AI assistant) */
export function applyRevisionsBy(editor: Editor, author: string, mode: 'accept' | 'reject'): void {
  applyRevisions(
    editor,
    collectRevisions(editor.state.doc).flatMap((r) => revisionBy(r, author) ?? []),
    mode,
  )
}

// Different revisions can cover exactly the same text. Moving the caret replaces the selection.
const navigated = new WeakMap<Selection, RevisionRange>()

function selectionOf(doc: PmNode, { from, to, kind, nested }: RevisionRange) {
  if (nested) return NodeSelection.create(doc, from)
  if (kind === 'cellIns') return CellSelection.create(doc, from)
  if (kind === 'rowIns' && doc.nodeAt(from)!.childCount === 1)
    return CellSelection.create(doc, from + 1)
  return TextSelection.between(doc.resolve(from), doc.resolve(to))
}

function currentRevision(editor: Editor): RevisionRange | null {
  const { doc, selection } = editor.state
  const target = navigated.get(selection)
  if (target) return target
  const ranges = collectRevisions(editor.state.doc)
  if (ranges.length === 0) return null
  const { head, empty } = selection
  const atHead = ranges.filter((r) => head >= r.from && head <= r.to)
  if (empty && atHead.length)
    // of several over the same text the first, as Next picks it
    return atHead.reduce((inner, r) => (r.to - r.from < inner.to - inner.from ? r : inner))
  return (
    ranges.find((r) => selectionOf(doc, r).eq(selection)) ??
    atHead[0] ??
    ranges.find((r) => r.from > head) ??
    ranges[0]
  )
}

export function acceptCurrentRevision(editor: Editor): boolean {
  const r = currentRevision(editor)
  if (!r) return false
  applyRevisions(editor, [r], 'accept')
  return true
}

export function rejectCurrentRevision(editor: Editor): boolean {
  const r = currentRevision(editor)
  if (!r) return false
  applyRevisions(editor, [r], 'reject')
  return true
}

/** the next / previous revision after the selection (wraps around) */
export function nextRevision(editor: Editor, dir: 1 | -1): RevisionRange | null {
  const ranges = collectRevisions(editor.state.doc)
  if (ranges.length === 0) return null
  const target = navigated.get(editor.state.selection)
  if (target) {
    const index = ranges.findIndex(
      (r) =>
        r.from === target.from &&
        r.to === target.to &&
        r.kind === target.kind &&
        r.nested?.index === target.nested?.index,
    )
    return ranges[(index + dir + ranges.length) % ranges.length]
  }
  // compare range starts so adjacent revisions (shared boundary) still advance
  const anchor = editor.state.selection.from
  return dir === 1
    ? (ranges.find((r) => r.from > anchor) ?? ranges[0])
    : ([...ranges].reverse().find((r) => r.from < anchor) ?? ranges[ranges.length - 1])
}

export function selectRevision(editor: Editor, target: RevisionRange): void {
  const tr = editor.state.tr
  tr.setSelection(selectionOf(tr.doc, target))
  navigated.set(tr.selection, target)
  tr.scrollIntoView()
  tr.setMeta(TRACK_IGNORE, true)
  editor.view.dispatch(tr)
}

/** move the selection to the next / previous revision (wraps around) */
export function gotoRevision(editor: Editor, dir: 1 | -1): RevisionRange | null {
  const target = nextRevision(editor, dir)
  if (target) selectRevision(editor, target)
  return target
}

export interface TrackChangesStorage {
  warnedNested?: boolean
  enabled: boolean
  author: string
}

declare module '@tiptap/core' {
  interface Storage {
    trackChanges: TrackChangesStorage
  }
}

/**
 * Records edits as tracked changes while `storage.enabled`:
 * what was put in is marked inserted, what was taken out is put back marked deleted
 * (record-changes.ts); deleting your own tracked insertion really deletes it.
 */
export const TrackChangesExtension = Extension.create<object, TrackChangesStorage>({
  name: 'trackChanges',

  addStorage() {
    return { enabled: false, author: t('editorDefaultAuthor') }
  },

  addKeyboardShortcuts() {
    const storage = this.storage
    /**
     * Backspace or Delete over what is already marked deleted would only put it straight back:
     * as in Word it steps over that text, and over deleted paragraph marks, to the live
     * character behind it.
     */
    const skipStruck = (dir: -1 | 1) => (): boolean => {
      if (!storage.enabled) return false
      const { state, view } = this.editor
      const { doc, selection } = state
      if (!selection.empty || !selection.$from.parent.isTextblock) return false
      const beside = (at: number) =>
        dir < 0 ? doc.resolve(at).nodeBefore : doc.resolve(at).nodeAfter
      const isStruck = (node: PmNode) => node.marks.some((mark) => mark.type.name === 'del')
      let pos = selection.from
      let next = beside(pos)
      for (;;) {
        if (next && isStruck(next)) pos += dir * next.nodeSize
        else if (next) break
        else {
          const $pos = doc.resolve(pos)
          const edge = dir < 0 ? $pos.before() : $pos.after()
          const other = beside(edge)
          const ending = dir < 0 ? other : $pos.parent
          if (!other || !isParagraph(other) || !ending!.attrs.paraMarkDel) break
          pos = edge + dir
        }
        next = beside(pos)
      }
      if (pos === selection.from) return false
      const caret = state.tr.setSelection(TextSelection.create(doc, pos))
      if (!next) {
        // the paragraph's edge: the caret waits there for the next press
        view.dispatch(caret)
        return true
      }
      const [first] = next.isText ? graphemes(next.text!).slice(dir < 0 ? -1 : 0) : []
      const end = pos + dir * (first?.length ?? next.nodeSize)
      view.dispatch((dir < 0 ? caret : state.tr).delete(Math.min(pos, end), Math.max(pos, end)))
      return true
    }
    return { Backspace: skipStruck(-1), Delete: skipStruck(1) }
  },

  addProseMirrorPlugins() {
    const storage = this.storage
    const editor = this.editor
    // edits made while the IME is composing; recorded at compositionend so the
    // ins mark never rewrites the composition's DOM (Chromium aborts otherwise)
    let composition: TrackedEdit | null = null
    return [
      new Plugin({
        key: new PluginKey('trackChangesRecorder'),
        props: {
          handleDOMEvents: {
            // ProseMirror deletes a selection over paragraphs here on its own, and Undo would
            // take that and the typed text apart: as part of the composition they are one change
            compositionstart: (view) => {
              const { selection, tr } = view.state
              const { $from, $to, empty } = selection
              if (!storage.enabled || view.composing || empty || $from.sameParent($to)) return false
              const { input } = view as unknown as { input: { compositionID: number } }
              view.dispatch(tr.deleteSelection().setMeta('composition', input.compositionID))
              return false
            },
            // PM keeps the doc in sync during composition and often dispatches
            // nothing at compositionend; poke a transaction to record it
            compositionend: (view) => {
              setTimeout(() => {
                if (composition && !view.isDestroyed && !view.composing)
                  view.dispatch(view.state.tr)
              }, 0)
              return false
            },
          },
        },
        filterTransaction: (tr) => !storage.enabled || recordable(tr),
        appendTransaction: (transactions, oldState, newState) => {
          if (!storage.enabled) {
            composition = null
            return null
          }
          const steps = transactions.flatMap((t) =>
            t.steps.map((step, i) => ({
              step: withoutReopened(step, t.docs[i]!),
              docBefore: t.docs[i]!,
              ignored: isIgnored(t),
            })),
          )
          const tracked = transactions.filter((t) => t.docChanged && !isIgnored(t))
          let composing = false
          try {
            composing = Boolean(editor.view?.composing)
          } catch {
            /* headless editor */
          }
          // the IME commit lands after view.composing flips false (PM flushes the
          // final composition DOM records in a microtask from compositionend and
          // tags them); recording it as a plain edit struck the provisional text
          if (tracked.length > 0 && tracked.every((t) => t.getMeta('composition'))) composing = true
          const edit: TrackedEdit = {
            before: composition?.before ?? oldState.doc,
            steps: [...(composition?.steps ?? []), ...steps],
            composed: !!composition,
          }
          if (composing) {
            if (composition || tracked.length) composition = { ...edit, composed: true }
            return null
          }
          composition = null
          if (edit.steps.every(({ ignored }) => ignored)) return null
          const date = wordNow()
          return recordChanges(newState, edit, { author: storage.author, date })
        },
      }),
      // after the recorder, which puts a table deleted by hand back
      new Plugin({
        appendTransaction: (transactions, _, { tr }) => {
          if (transactions.some(({ docChanged }) => docChanged)) endWaits(tr)
          return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
        },
      }),
    ]
  },
})
