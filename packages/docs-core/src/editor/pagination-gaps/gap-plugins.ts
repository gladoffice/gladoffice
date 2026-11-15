// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { rangeSlot } from '../../dom-range'
import { TopLevelPositions } from '../top-level-pos'
import { sameGaps } from './sync'

export const anchorRange = rangeSlot()

export const key = new PluginKey<DecorationSet>('paginationGaps')

/**
 * The decoration metas of one pagination pass, dispatched as a single
 * transaction. Each dispatch is a view update whose next DOM read forces a
 * whole-document layout, so four dispatches per pass cost four layouts.
 */
export class LayoutBatch {
  private readonly metas: Array<[PluginKey | string, unknown]> = []
  private readonly after: Array<() => void> = []

  constructor(private readonly view: EditorView) {}

  set(key: PluginKey | string, value: unknown): void {
    this.metas.push([key, value])
  }

  /** DOM-only work that must follow the dispatch */
  then(fn: () => void): void {
    this.after.push(fn)
  }

  commit(): void {
    if (this.metas.length > 0) {
      let tr = this.view.state.tr.setMeta('addToHistory', false)
      for (const [k, v] of this.metas) tr = tr.setMeta(k, v)
      this.view.dispatch(tr)
    }
    for (const fn of this.after) fn()
  }
}

/**
 * Always-on pagination in the canvas: renders a "page gap" widget before each
 * page-leading block (previous page's bottom margin + gray inter-page band +
 * next page's top margin). Decorations are visual only; document content and
 * saving are unaffected. Positions are driven by App's pagination measurement;
 * gaps map along transactions while editing and are rebuilt wholesale after a debounce.
 */
export const PaginationGapsExtension = Extension.create({
  name: 'paginationGaps',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(key) as DecorationSet | undefined
            if (next) return next
            return set.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state) {
            return key.getState(state)
          },
        },
      }),
    ]
  },
})

const rowFillKey = new PluginKey<DecorationSet>('paginationRowFills')

/**
 * Split declared-height table rows: node decorations stretching the tr to the
 * engine's target height (Word re-honors an atLeast trHeight on the continuation
 * page fragment). Separate from the page-gap set: the pagination preview clears
 * the gaps while measuring, but these heights are real layout that must persist.
 */
export const RowFillsExtension = Extension.create({
  name: 'paginationRowFills',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: rowFillKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(rowFillKey) as DecorationSet | undefined
            if (next) return next
            return set.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state) {
            return rowFillKey.getState(state)
          },
        },
      }),
    ]
  },
})

/** The fill renders an integer CSS height, so the stored extra is measured
 *  against that rounded height: the next pass recovers the natural height
 *  exactly instead of drifting by the rounding remainder every remeasure. */
export function rowFillAttrs(
  targetPx: number,
  extraPx = 0,
  gapPx = 0,
): { style: string; 'data-split-extra'?: string } {
  // the target is a row pitch (tr top to tr top): a separate-borders row owns the
  // border-spacing below it, which the tr height would otherwise add once per pass
  const h = Math.round(targetPx - gapPx)
  const extra = extraPx > 0 ? h + gapPx - (targetPx - extraPx) : 0
  return { style: `height:${h}px`, ...(extra > 0 ? { 'data-split-extra': extra.toFixed(1) } : {}) }
}

/** vertical border-spacing of the row's table (w:tblCellSpacing tables), else 0 */
function rowGapPx(tr: Element): number {
  const table = tr.closest('table')
  if (!table) return 0
  const cs = getComputedStyle(table)
  if (cs.borderCollapse !== 'separate') return 0
  const parts = cs.borderSpacing.split(' ')
  return parseFloat(parts[1] ?? parts[0]) || 0
}

/** Apply/replace the split-row height patches (an empty list clears them). */
export function setRowFills(
  view: EditorView,
  fills: Array<{ el: Element; targetPx: number; extraPx?: number }>,
  batch?: LayoutBatch,
): void {
  const decos: Decoration[] = []
  for (const [i, fill] of fills.entries()) {
    const attrs = rowFillAttrs(fill.targetPx, fill.extraPx, rowGapPx(fill.el))
    try {
      const $inside = view.state.doc.resolve(view.posAtDOM(fill.el, 0))
      for (let d = $inside.depth; d > 0; d--) {
        if ($inside.node(d).type.name !== 'docTableRow') continue
        decos.push(
          Decoration.node($inside.before(d), $inside.after(d), attrs, {
            key: `row-fill-${i}-${attrs.style}-${attrs['data-split-extra'] ?? ''}`,
          }),
        )
        break
      }
    } catch {
      // unmapped DOM (nested-table NodeView etc.): skip, the row keeps its natural height
    }
  }
  const next = DecorationSet.create(view.state.doc, decos)
  const prev = rowFillKey.getState(view.state)
  if (!prev || !sameGaps(prev, next)) {
    if (batch) batch.set(rowFillKey, next)
    else view.dispatch(view.state.tr.setMeta(rowFillKey, next).setMeta('addToHistory', false))
  }
}

/**
 * Blocks whose sole line exceeds the column capacity (oversized inline
 * pictures): clip the block to the engine's landing-column capacity (Word
 * overflow-clips such a line at the page bottom instead of painting into later
 * pages). The targets are protected-block NodeViews, which don't apply node
 * decorations — patch their DOM directly with the observer paused (the
 * column-layout technique); re-applied by every remeasure pass, and the
 * data-oversize-clip marker lets fillLineBoxes re-derive the flag from the
 * unclipped ink so the layout can't oscillate. Real layout, like the row
 * fills: preview clones and print inherit it. An empty list clears all clips.
 */
export function setOversizeClips(
  view: EditorView,
  clips: Array<{ el: HTMLElement; clipPx: number }>,
): void {
  const obs = (view as unknown as { domObserver?: { stop(): void; start(): void } }).domObserver
  obs?.stop()
  try {
    const want = new Map(clips.map((c) => [c.el, c.clipPx]))
    for (const el of Array.from(view.dom.querySelectorAll<HTMLElement>('[data-oversize-clip]'))) {
      if (want.has(el)) continue
      el.removeAttribute('data-oversize-clip')
      el.classList.remove('doc-oversize-clip')
      el.style.removeProperty('max-height')
    }
    for (const [el, clipPx] of want) {
      const px = clipPx.toFixed(1)
      if (el.dataset.oversizeClip === px) continue
      el.dataset.oversizeClip = px
      el.classList.add('doc-oversize-clip')
      el.style.maxHeight = `${px}px`
    }
  } finally {
    obs?.start()
  }
}

const floatVKey = new PluginKey<DecorationSet>('paginationFloatVShifts')

/**
 * Page/margin-anchored floated tables (w:tblpPr vertAnchor page|margin): node
 * decorations carrying the engine's downward shift to the tblpY target as the
 * --tblp-dy margin. Like the row fills, these are real layout (not page-gap
 * decoration) and must persist through the preview's gap clearing.
 */
export const FloatVShiftsExtension = Extension.create({
  name: 'paginationFloatVShifts',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: floatVKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(floatVKey) as DecorationSet | undefined
            if (next) return next
            return set.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state) {
            return floatVKey.getState(state)
          },
        },
      }),
    ]
  },
})

/** transaction meta set when the set of flowed floating tables changed: the
 *  reflow moves real layout, so the pagination pass must run again */
export const floatFlowChangedMeta = 'paginationFloatFlowChanged'

/** element inside a CSS-floated (not flowed) w:tblpPr table */
export function insideFloatTable(el: Element): boolean {
  const t = el.parentElement?.closest('.doc-table-float-left, .doc-table-float-right')
  return !!t && !t.classList.contains('doc-table-float-flow')
}

/** Apply/replace the anchored-table shifts, the over-page float flows and the
 *  float-carry spacers (an empty list clears them). A `flow` entry renders the
 *  floating table in normal flow (doc-table-float-flow) instead of shifting it.
 *  A `carryPx` entry puts a flow spacer of that height before `el` (the anchor
 *  paragraph of a split floating table starts beside the table's last portion;
 *  the spacer is real flow space, unlike a page gap). */
export function setFloatVShifts(
  view: EditorView,
  shifts: Array<{ el: Element; dyPx: number; flow?: boolean; carryPx?: number }>,
  batch?: LayoutBatch,
): void {
  const decos: Decoration[] = []
  const flowKeys: string[] = []
  const positions = new TopLevelPositions(view)
  for (const [i, shift] of shifts.entries()) {
    if (shift.carryPx !== undefined) {
      const carry = Math.round(shift.carryPx * 10) / 10
      if (carry < 0.5) continue
      try {
        const pos =
          positions.of(shift.el)?.from ??
          view.state.doc.resolve(view.posAtDOM(shift.el, 0)).before(1)
        decos.push(
          Decoration.widget(
            pos,
            () => {
              const div = document.createElement('div')
              div.className = 'page-float-carry'
              div.contentEditable = 'false'
              div.style.height = `${carry}px`
              return div
            },
            { side: -1, key: `tblp-carry-${i}-${carry}` },
          ),
        )
      } catch {
        /* stale element: skip this round */
      }
      continue
    }
    const dy = Math.round(shift.dyPx * 10) / 10
    if (!shift.flow && Math.abs(dy) < 0.5) continue
    try {
      // a top-level table / protected block resolves from the walk; nested ones (cell content) still scan
      const top = shift.el.parentElement === view.dom ? positions.of(shift.el) : null
      let range: { from: number; to: number } | null = null
      // a protected block is an atom: a position inside it resolves past it,
      // so the walk below never meets it (page-anchored wrapped pictures and
      // textboxes then kept their flow position)
      const atTop = top ? view.state.doc.nodeAt(top.from) : null
      if (top && atTop?.type.name === 'docProtected') {
        range = { from: top.from, to: top.from + atTop.nodeSize }
      } else {
        const $inside = view.state.doc.resolve(top ? top.from + 1 : view.posAtDOM(shift.el, 0))
        for (let d = $inside.depth; d > 0; d--) {
          const name = $inside.node(d).type.name
          if (name !== 'docTable' && name !== 'docProtected') continue
          range = { from: $inside.before(d), to: $inside.after(d) }
          break
        }
      }
      if (range) {
        if (shift.flow) {
          flowKeys.push(String(range.from))
          decos.push(
            Decoration.node(
              range.from,
              range.to,
              { class: 'doc-table-float-flow' },
              { key: `tblp-flow-${i}`, flow: true },
            ),
          )
        } else {
          decos.push(
            Decoration.node(
              range.from,
              range.to,
              { style: `--tblp-dy:${dy}px`, 'data-tblp-dy': String(dy) },
              { key: `tblp-dy-${i}-${dy}` },
            ),
          )
        }
      }
    } catch {
      // unmapped DOM: skip, the table keeps its flow position
    }
  }
  const next = DecorationSet.create(view.state.doc, decos)
  const prev = floatVKey.getState(view.state)
  if (!prev || !sameGaps(prev, next)) {
    const prevFlow = (prev?.find(undefined, undefined, (spec) => spec.flow === true) ?? [])
      .map((d) => String(d.from))
      .sort()
    const flowChanged = prevFlow.join(',') !== flowKeys.sort().join(',')
    if (batch) {
      batch.set(floatVKey, next)
      batch.set(floatFlowChangedMeta, flowChanged)
    } else {
      view.dispatch(
        view.state.tr
          .setMeta(floatVKey, next)
          .setMeta(floatFlowChangedMeta, flowChanged)
          .setMeta('addToHistory', false),
      )
    }
  }
}
