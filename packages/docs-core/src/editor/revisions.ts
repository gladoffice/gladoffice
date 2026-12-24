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
 * so both accepting and rejecting remove it.
 */
import { Extension, type Editor } from '@tiptap/core'
import type { RevisionInfo } from '@gladoffice/docx-engine'
import type { Fragment, Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import {
  AddMarkStep,
  Mapping,
  RemoveMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
} from '@tiptap/pm/transform'
import { t } from '../i18n/locale'
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  formatSnapshot,
  markRevision,
  PARAGRAPH_NODE_TYPES,
  paragraphPropertiesChanged,
  paragraphSnapshot,
  type RevisionRange,
  TRACK_IGNORE,
  TRACKED_FORMAT_MARKS,
} from './revision-fields'
import { applyRevisions } from './settle-revisions'
import { lastGrapheme } from './word-range'
import {
  composedStep,
  deletedBlock,
  inlineText,
  NEW_PARAGRAPH,
  ownBlock,
  type PendingIme,
  placesOf,
  recordable,
  restoreJoin,
  splitsAndJoins,
} from './tracked-splits'

export {
  PARAGRAPH_FORMAT_FIELDS,
  TEXT_STYLE_FIELDS,
  TRACK_IGNORE,
  type RevisionRange,
} from './revision-fields'
export { applyRevisions } from './settle-revisions'

/**
 * The tracked changes in document order. One author's changes of one kind that touch are one: the
 * end of a text's range goes past the paragraph's closing token when its mark is changed too.
 */
export function collectRevisions(doc: PmNode): RevisionRange[] {
  const out: RevisionRange[] = []

  // Table row / cell revisions (trPr w:ins/w:del, tcPr w:cellIns/w:cellDel).
  // Text ins/del marks inside such a row/cell belong to the same revision and
  // are suppressed in the text pass (Word: one revision per inserted/deleted row).
  const tableRevs: RevisionRange[] = []
  const suppressed: Array<{ from: number; to: number; kind: 'ins' | 'del' }> = []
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
    suppressed.push({ from: pos, to: pos + node.nodeSize, kind: revision.kind })
  })
  doc.descendants((node, pos) => {
    const name = node.type.name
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
    suppressed.push({ from: pos, to: pos + node.nodeSize, kind: rev.kind })
  })
  // inserted text deleted inside such a block is a change of its own: settling one leaves the other
  const isSuppressed = (pos: number, kind: 'ins' | 'del' | 'both') =>
    suppressed.some((s) => pos >= s.from && pos < s.to && s.kind === kind)

  // First pass: collect paragraph revisions at any depth, including table cells.
  doc.descendants((node, pos) => {
    if (!PARAGRAPH_NODE_TYPES.has(node.type.name)) return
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
  const add = (from: number, to: number, kind: RevisionRange['kind'], by: RevisionInfo) => {
    const author = String(by.author ?? '')
    const prev = out[out.length - 1]
    if (prev && prev.to === from && prev.kind === kind && prev.author === author) prev.to = to
    else out.push({ from, to, kind, author, ...(by.date ? { date: String(by.date) } : {}) })
  }
  const addContent = (from: number, to: number, ins?: RevisionInfo, del?: RevisionInfo) => {
    const kind = ins && del ? 'both' : ins ? 'ins' : 'del'
    if (isSuppressed(from, kind)) return
    const by = (del ?? ins)!
    add(from, to, by.move && kind !== 'both' ? (del ? 'moveFrom' : 'moveTo') : kind, by)
  }
  doc.descendants((block, start) => {
    if (!block.isTextblock) return
    block.descendants((node, offset) => {
      const pos = start + 1 + offset
      const info = (name: string) =>
        node.marks.find((m) => m.type.name === name)?.attrs as RevisionInfo | undefined
      const [ins, del, rpr] = [info('ins'), info('del'), info('rprChange')]
      if (ins || del) addContent(pos, pos + node.nodeSize, ins, del)
      else if (rpr && node.isText) add(pos, pos + node.nodeSize, 'rPrChange', rpr)
    })
    const [ins, del] = [markRevision(block, 'ins'), markRevision(block, 'del')]
    const end = start + block.nodeSize
    if (ins || del) addContent(end - 1, end, ins ?? undefined, del ?? undefined)
  })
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

/** accept / reject only the revisions of one author (e.g. the AI assistant) */
export function applyRevisionsBy(editor: Editor, author: string, mode: 'accept' | 'reject'): void {
  applyRevisions(
    editor,
    collectRevisions(editor.state.doc).filter((r) => r.author === author),
    mode,
  )
}

/** the revision containing the selection head, else the next one, else the first */
function currentRevision(editor: Editor): RevisionRange | null {
  const ranges = collectRevisions(editor.state.doc)
  if (ranges.length === 0) return null
  const head = editor.state.selection.head
  return (
    ranges.find((r) => head >= r.from && head <= r.to) ??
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
  // compare range starts so adjacent revisions (shared boundary) still advance
  const anchor = editor.state.selection.from
  return dir === 1
    ? (ranges.find((r) => r.from > anchor) ?? ranges[0])
    : ([...ranges].reverse().find((r) => r.from < anchor) ?? ranges[ranges.length - 1])
}

export function selectRevision(editor: Editor, target: RevisionRange): void {
  const tr = editor.state.tr
  // between: row/cell-level revision range endpoints are not text positions; snap to the nearest selectable text position
  tr.setSelection(TextSelection.between(tr.doc.resolve(target.from), tr.doc.resolve(target.to)))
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
 * - inserted content gets the ins mark
 * - deleted inline content is re-inserted struck through with the del mark
 *   (deleting your own tracked insertion really deletes it)
 *
 * A deletion over paragraphs strikes their text and keeps them apart (tracked-splits.ts).
 * Accept/reject and save fidelity work on run-level w:ins / w:del, matching the engine's
 * revision model.
 */
export const TrackChangesExtension = Extension.create<object, TrackChangesStorage>({
  name: 'trackChanges',

  addStorage() {
    return { enabled: false, author: t('editorDefaultAuthor') }
  },

  addKeyboardShortcuts() {
    const storage = this.storage
    /**
     * Backspace over text already marked deleted is a no-op (the recorder puts it
     * straight back), which would trap the caret. Word skips such text, so step
     * over the struck run and delete the live character in front of it instead.
     */
    const skipStruckRun = (): boolean => {
      if (!storage.enabled) return false
      const { state, view } = this.editor
      const { selection, schema } = state
      const delType = schema.marks.del
      if (!delType || !selection.empty) return false
      const $pos = selection.$from
      if ($pos.parentOffset === 0) return false
      const isStruck = (offset: number): boolean => {
        const index = $pos.parent.childAfter(offset).index
        const child = $pos.parent.maybeChild(index)
        return !!child?.marks.some((mark) => mark.type === delType)
      }
      if (!isStruck($pos.parentOffset - 1)) return false
      const blockStart = $pos.start()
      let offset = $pos.parentOffset - 1
      while (offset > 0 && isStruck(offset - 1)) offset -= 1
      if (offset === 0) {
        // nothing live left in this block: park the caret before the struck run
        view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, blockStart)))
        return true
      }
      const runStart = blockStart + offset
      this.editor.commands.command(({ tr, dispatch }) => {
        tr.setSelection(TextSelection.create(tr.doc, runStart))
        if (dispatch) dispatch(tr)
        return true
      })
      const { node } = $pos.parent.childBefore(offset)
      const size = node?.isText ? lastGrapheme(node.text!).length : 1
      return this.editor.commands.deleteRange({ from: runStart - size, to: runStart })
    }
    return { Backspace: skipStruckRun }
  },

  addProseMirrorPlugins() {
    const storage = this.storage
    const editor = this.editor
    // edits made while the IME is composing; recorded at compositionend so the
    // ins mark never rewrites the composition's DOM (Chromium aborts otherwise).
    // base/mapping snapshot the pre-composition doc: the flush diffs the final
    // span against it, because PM's IME DOM re-reads can replace far more than
    // the composed text (runs whose marks don't round-trip the DOM)
    let pendingIme: PendingIme | null = null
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
            // nothing at compositionend; poke a transaction to flush pendingIme
            compositionend: (view) => {
              setTimeout(() => {
                if (pendingIme && !view.isDestroyed && !view.composing) view.dispatch(view.state.tr)
              }, 0)
              return false
            },
          },
        },
        filterTransaction: (tr) => !storage.enabled || recordable(tr),
        appendTransaction: (transactions, oldState, newState) => {
          if (!storage.enabled) {
            pendingIme = null
            return null
          }
          const tracked = transactions.filter(
            (t) => t.docChanged && !t.getMeta(TRACK_IGNORE) && !t.getMeta('history$'),
          )
          let composing = false
          try {
            composing = Boolean(editor.view?.composing)
          } catch {
            /* headless editor */
          }
          // the IME commit lands after view.composing flips false (PM flushes the
          // final composition DOM records in a microtask from compositionend and
          // tags them); recording it as a plain edit struck the provisional text
          if (!composing && tracked.length > 0 && tracked.every((t) => t.getMeta('composition'))) {
            composing = true
          }
          const composed = !composing && pendingIme && composedStep(pendingIme, oldState.doc)
          if (pendingIme) {
            for (const transaction of transactions) {
              pendingIme.from = transaction.mapping.map(pendingIme.from, -1)
              pendingIme.to = transaction.mapping.map(pendingIme.to, 1)
              pendingIme.mapping.appendMapping(transaction.mapping)
            }
          }
          const flush = composing || composed ? null : pendingIme
          if (!composing) pendingIme = null
          if (tracked.length === 0 && !flush && !composed) return null
          const oldDoc = composed ? composed.docBefore : oldState.doc

          const insType = newState.schema.marks.ins
          const delType = newState.schema.marks.del
          if (!insType || !delType) return null

          // flatten steps across transactions with a shared mapping to the final doc
          const steps = [
            ...(composed ? [composed] : []),
            ...tracked.flatMap((t) => t.steps.map((step, i) => ({ step, docBefore: t.docs[i] }))),
          ]
          const mapping = new Mapping(steps.map(({ step }) => step.getMap()))

          // Affected span in final-doc coordinates: the scans below only visit
          // blocks intersecting it (blocks outside the step ranges cannot change).
          let spanFrom = Infinity
          let spanTo = -Infinity
          let unbounded = false
          steps.forEach(({ step }, idx) => {
            const tail = mapping.slice(idx + 1)
            let ranged = false
            step.getMap().forEach((_oldStart, _oldEnd, from, to) => {
              ranged = true
              spanFrom = Math.min(spanFrom, tail.map(from, -1))
              spanTo = Math.max(spanTo, tail.map(to, 1))
            })
            if (ranged) return
            if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
              spanFrom = Math.min(spanFrom, tail.map(step.from, -1))
              spanTo = Math.max(spanTo, tail.map(step.to, 1))
            } else {
              // AttrStep and other rangeless steps expose pos; anything else falls
              // back to a whole-doc scan
              const pos = (step as unknown as { pos?: number }).pos
              if (typeof pos === 'number') {
                spanFrom = Math.min(spanFrom, tail.map(pos, -1))
                spanTo = Math.max(spanTo, tail.map(pos, 1) + 1)
              } else unbounded = true
            }
          })

          if (composing) {
            if (spanFrom <= spanTo && !unbounded) {
              const from = Math.max(0, spanFrom)
              const to = Math.min(newState.doc.content.size, spanTo)
              if (pendingIme) {
                pendingIme.from = Math.min(pendingIme.from, from)
                pendingIme.to = Math.max(pendingIme.to, to)
              } else {
                pendingIme = {
                  from,
                  to,
                  base: oldState.doc,
                  mapping: new Mapping(transactions.flatMap((t) => t.mapping.maps)),
                }
              }
            }
            return null
          }

          let newFrom = 0
          let newTo = 0
          let oldFrom = 0
          let oldTo = 0
          if (unbounded) {
            newTo = newState.doc.content.size
            oldTo = oldDoc.content.size
          } else if (spanFrom <= spanTo) {
            newFrom = Math.max(0, spanFrom - 1)
            newTo = Math.min(newState.doc.content.size, spanTo + 1)
            // exact preimage: old/new scans must cover matching block sets, or the
            // anchor diff below would mistake one-sided coverage for a delete/insert
            const inverted = mapping.invert()
            oldFrom = Math.max(0, inverted.map(newFrom, -1))
            oldTo = Math.min(oldDoc.content.size, inverted.map(newTo, 1))
          }

          const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
          const insMark = insType.create({ author: storage.author, date: now })
          const delMark = delType.create({ author: storage.author, date: now })

          const tr = newState.tr
          tr.setMeta(TRACK_IGNORE, true)
          let changed = false
          const recordedFormatRanges = new Set<string>()

          // Paragraph-property commands are SetNodeMarkup/ReplaceAround operations.
          // Comparing mapped textblocks catches alignment, spacing, indentation,
          // styles, heading conversions, and list level/type changes without
          // depending on the command's concrete ProseMirror step class.
          const { kept, originalAfter, joined } = splitsAndJoins(steps, mapping, newState.doc)
          const places = placesOf(oldDoc, oldFrom, oldTo, newState.doc, mapping)
          const taken = new Set(places.values())
          const movedTo = new Map<number, number>()
          newState.doc.nodesBetween(newFrom, newTo, (node, pos) => {
            const index = node.attrs?.docxIndex
            if (typeof index === 'number' && !taken.has(pos)) movedTo.set(index, pos)
            return false
          })
          const matchedNewPositions = new Set<number>()
          const deletedBlocks: Array<{ node: PmNode; pos: number }> = []
          // old positions of blocks recorded as deleted (or moved away): the
          // paragraph-property diff below must not compare them with whatever
          // block now sits at their mapped position
          const deletedOldPositions = new Set<number>()
          const pushDeleted = (node: PmNode, oldPos: number) => {
            const $at = newState.doc.resolve(mapping.map(oldPos, -1))
            // the last first: of those deleted at one place, each goes in before the one after it
            deletedBlocks.unshift({ node, pos: $at.depth ? $at.after(1) : $at.pos })
            deletedOldPositions.add(oldPos)
          }
          oldDoc.nodesBetween(oldFrom, oldTo, (before, oldPos) => {
            const index = before.attrs?.docxIndex
            const ownInsertion = ownBlock(before, storage.author)
            if (joined.some((r) => oldPos < r.to && oldPos + before.nodeSize > r.from)) {
              deletedOldPositions.add(oldPos)
              return false
            }
            if (typeof index === 'number') {
              const place = places.get(oldPos)
              if (place !== undefined) matchedNewPositions.add(place)
              else if (!ownInsertion) pushDeleted(before, oldPos)
              else if (movedTo.has(index)) matchedNewPositions.add(movedTo.get(index)!)
              return false
            }
            // after what was inserted right in front of it
            const mapped = mapping.map(oldPos, 1)
            // a non-empty block whose whole range collapsed to one point was
            // deleted outright; the block now at `mapped` is its next sibling
            const collapsed =
              before.content.size > 0 && mapped === mapping.map(oldPos + before.nodeSize, -1)
            const after = collapsed ? null : newState.doc.nodeAt(mapped)
            if (
              after &&
              (after.type === before.type ||
                (PARAGRAPH_NODE_TYPES.has(after.type.name) &&
                  PARAGRAPH_NODE_TYPES.has(before.type.name)))
            )
              matchedNewPositions.add(mapped)
            else if (!ownInsertion) pushDeleted(before, oldPos)
            return false
          })
          for (const { node, pos } of deletedBlocks.sort((a, b) => b.pos - a.pos)) {
            tr.insert(tr.mapping.map(pos, -1), deletedBlock(node, storage.author, now))
            changed = true
          }
          newState.doc.nodesBetween(newFrom, newTo, (node, pos) => {
            if ((kept.get(pos) ?? matchedNewPositions.has(pos)) || node.attrs?.blockRevision)
              return false
            tr.setNodeMarkup(tr.mapping.map(pos, 1), undefined, {
              ...node.attrs,
              // the paragraph after an empty one made in front of it keeps what is its own
              ...(originalAfter.has(pos) ? NEW_PARAGRAPH : {}),
              blockRevision: { kind: 'ins', author: storage.author, date: now },
            })
            changed = true
            return false
          })

          // Native table row commands preserve the table anchor. Record the
          // single contiguous row span they insert/delete using trPr revisions.
          for (const [oldPos, pos] of places) {
            const [oldTable, nextTable] = [oldDoc.nodeAt(oldPos)!, newState.doc.nodeAt(pos)!]
            if (oldTable.type.name !== 'docTable' || nextTable.type.name !== 'docTable') continue
            const oldRows = [...oldTable.content.content]
            const newRows = [...nextTable.content.content]
            let prefix = 0
            while (
              prefix < oldRows.length &&
              prefix < newRows.length &&
              oldRows[prefix].eq(newRows[prefix])
            )
              prefix++
            let suffix = 0
            while (
              suffix < oldRows.length - prefix &&
              suffix < newRows.length - prefix &&
              oldRows[oldRows.length - 1 - suffix].eq(newRows[newRows.length - 1 - suffix])
            )
              suffix++
            const oldMiddle = oldRows.slice(prefix, oldRows.length - suffix)
            const newMiddle = newRows.slice(prefix, newRows.length - suffix)
            const rowPos = (rowIndex: number) => {
              let at = pos + 1
              for (let i = 0; i < rowIndex; i++) at += newRows[i].nodeSize
              return at
            }
            if (oldMiddle.length === 0 && newMiddle.length > 0) {
              for (let i = 0; i < newMiddle.length; i++) {
                const pos = tr.mapping.map(rowPos(prefix + i), 1)
                tr.setNodeMarkup(pos, undefined, {
                  ...newMiddle[i].attrs,
                  rowRevision: { kind: 'ins', author: storage.author, date: now },
                  rawTrPr:
                    `<w:trPr><w:ins w:author="${escapeMarkup(storage.author)}"` +
                    ` w:date="${now}"/></w:trPr>`,
                })
              }
              changed = true
            } else if (oldMiddle.length > 0 && newMiddle.length === 0) {
              const insertionPos = rowPos(prefix)
              for (const row of [...oldMiddle].reverse()) {
                tr.insert(
                  tr.mapping.map(insertionPos, -1),
                  row.type.create(
                    {
                      ...row.attrs,
                      rowRevision: { kind: 'del', author: storage.author, date: now },
                      rawTrPr:
                        `<w:trPr><w:del w:author="${escapeMarkup(storage.author)}"` +
                        ` w:date="${now}"/></w:trPr>`,
                    },
                    row.content,
                    row.marks,
                  ),
                )
              }
              changed = true
            }
          }

          oldDoc.nodesBetween(oldFrom, oldTo, (before, oldPos) => {
            // before the type check: a deleted table's cells have no place to compare with
            if (deletedOldPositions.has(oldPos)) return false
            if (!PARAGRAPH_NODE_TYPES.has(before.type.name)) return
            if (ownBlock(before, storage.author)) return false
            const place = places.get(oldPos) ?? mapping.map(oldPos, 1)
            const newPos = originalAfter.get(place) ?? place
            const after = newState.doc.nodeAt(newPos)
            if (
              !after ||
              !PARAGRAPH_NODE_TYPES.has(after.type.name) ||
              !paragraphPropertiesChanged(before, after) ||
              after.attrs.pPrChange
            ) {
              return
            }
            // map through the re-inserted deleted blocks above
            tr.setNodeMarkup(tr.mapping.map(newPos, 1), undefined, {
              ...after.attrs,
              pPrChange: JSON.stringify({
                author: storage.author,
                date: now,
                old: paragraphSnapshot(before),
              }),
            })
            changed = true
          })

          steps.forEach(({ step, docBefore }, idx) => {
            if (
              (step instanceof AddMarkStep || step instanceof RemoveMarkStep) &&
              TRACKED_FORMAT_MARKS.has(step.mark.type.name)
            ) {
              const rprType = newState.schema.marks.rprChange
              if (!rprType) return
              const tail = mapping.slice(idx + 1)
              docBefore.nodesBetween(step.from, step.to, (node, pos) => {
                if (!node.isText) return
                const sourceFrom = Math.max(pos, step.from)
                const sourceTo = Math.min(pos + node.nodeSize, step.to)
                const from = tr.mapping.map(tail.map(sourceFrom, 1), 1)
                const to = tr.mapping.map(tail.map(sourceTo, -1), -1)
                if (from >= to) return
                const key = `${from}:${to}`
                if (recordedFormatRanges.has(key)) return
                recordedFormatRanges.add(key)
                const existing = node.marks.find((m) => m.type.name === 'rprChange')
                tr.addMark(
                  from,
                  to,
                  existing ??
                    rprType.create({
                      author: storage.author,
                      date: now,
                      old: formatSnapshot(node),
                    }),
                )
                changed = true
              })
              return
            }

            if (!(step instanceof ReplaceStep) && !(step instanceof ReplaceAroundStep)) return
            if (step instanceof ReplaceAroundStep) {
              const before = docBefore.nodeAt(step.from)
              const tail = mapping.slice(idx + 1)
              const after = newState.doc.nodeAt(tail.map(step.from, -1))
              if (
                before &&
                after &&
                PARAGRAPH_NODE_TYPES.has(before.type.name) &&
                PARAGRAPH_NODE_TYPES.has(after.type.name) &&
                before.content.eq(after.content) &&
                paragraphPropertiesChanged(before, after)
              ) {
                return
              }
            }
            const from = step.from
            const to = step.to
            const slice = step.slice
            const tail = mapping.slice(idx + 1)
            let insertsWholeBlocks = slice.openStart === 0 && slice.content.childCount > 0
            slice.content.forEach((child) => {
              if (!child.isBlock) insertsWholeBlocks = false
            })

            // mark inserted content
            if (slice.size > 0 && !insertsWholeBlocks) {
              const a = tr.mapping.map(tail.map(from, 1), 1)
              const b = tr.mapping.map(tail.map(from + slice.size, -1), -1)
              if (a < b) {
                tr.removeMark(a, b, delType)
                tr.addMark(a, b, insMark)
                changed = true
              }
            }

            // re-materialize deleted inline content, struck through
            if (to > from) {
              const removed = docBefore.slice(from, to)
              const strike = (content: Fragment): PmNode[] =>
                content.content.flatMap((child) => {
                  // deleting your own insertion removes it outright
                  if (
                    child.marks.some((m) => m.type === insType && m.attrs.author === storage.author)
                  )
                    return []
                  if (child.marks.some((m) => m.type === delType)) return [child]
                  return [child.mark([...child.marks, delMark])]
                })
              const pos = tr.mapping.map(tail.map(from + slice.size, -1), -1)
              let end: number | null
              // a deletion within one paragraph is re-inserted as it was
              if (removed.content.firstChild?.isInline && !removed.openStart && !removed.openEnd) {
                end = pos
                for (const child of strike(removed.content)) {
                  tr.insert(end, child)
                  end += child.nodeSize
                }
              } else
                end = restoreJoin(
                  tr,
                  pos,
                  { step, docBefore },
                  { author: storage.author, date: now, strike },
                )
              if (end !== null && end > pos) {
                // Leave the caret in front of the struck text, not behind it.
                // Behind it, the next Backspace targets content that is already
                // marked deleted — which this plugin restores verbatim — so the
                // user could only ever strike one character per position.
                if (newState.selection.empty && tr.mapping.map(newState.selection.from) === end)
                  tr.setSelection(TextSelection.create(tr.doc, pos))
              }
              // a join may change the paragraph's properties without putting text back
              if (end !== null) changed = true
            }
          })

          if (flush) {
            const max = newState.doc.content.size
            const from = Math.max(0, Math.min(flush.from, max))
            const to = Math.max(from, Math.min(flush.to, max))
            const inv = flush.mapping.invert()
            const baseMax = flush.base.content.size
            const baseFrom = Math.max(0, Math.min(inv.map(from, -1), baseMax))
            const baseTo = Math.max(baseFrom, Math.min(inv.map(to, 1), baseMax))
            const cur = inlineText(newState.doc, from, to)
            const base = inlineText(flush.base, baseFrom, baseTo)
            // trim the common affix so only the middle the composition really
            // changed gets recorded (a one-character IME edit used to redline
            // the whole paragraph when PM rewrote the surrounding runs)
            let prefix = 0
            let suffix = 0
            let removed: PmNode[] = []
            if (cur && base) {
              const limit = Math.min(base.text.length, cur.text.length)
              while (prefix < limit && base.text[prefix] === cur.text[prefix]) prefix++
              while (
                suffix < limit - prefix &&
                base.text[base.text.length - 1 - suffix] === cur.text[cur.text.length - 1 - suffix]
              )
                suffix++
              const midTo = base.text.length - suffix
              let at = 0
              for (const child of base.children) {
                const len = child.isText ? child.text!.length : 1
                const a = Math.max(prefix - at, 0)
                const b = Math.min(midTo - at, len)
                if (a < b)
                  removed.push(child.isText && (a > 0 || b < len) ? child.cut(a, b) : child)
                at += len
              }
              removed = removed.filter(
                (child) =>
                  // deleting your own insertion removes it outright
                  !child.marks.some((m) => m.type === insType && m.attrs.author === storage.author),
              )
            }
            const insFrom = tr.mapping.map(from + prefix, 1)
            const insTo = tr.mapping.map(to - suffix, -1)
            if (insFrom < insTo) {
              tr.removeMark(insFrom, insTo, delType)
              tr.addMark(insFrom, insTo, insMark)
              changed = true
            }
            if (removed.length > 0) {
              const at = Math.max(insFrom, insTo)
              const end = removed.reduce((acc, child) => {
                const struck = child.marks.some((m) => m.type === delType)
                  ? child
                  : child.mark([...child.marks, delMark])
                tr.insert(acc, struck)
                return acc + struck.nodeSize
              }, at)
              // same caret rule as above: keep it in front of the struck text
              if (newState.selection.empty && tr.mapping.map(newState.selection.from) === end) {
                tr.setSelection(TextSelection.create(tr.doc, at))
              }
              changed = true
            }
          }

          return changed ? tr : null
        },
      }),
    ]
  },
})
