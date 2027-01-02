// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { LineAnchor } from '../../pagination'
import { notExported } from '../not-exported'
import { TopLevelPositions } from '../top-level-pos'
import { anchorRange, key, type LayoutBatch } from './gap-plugins'
import { syncPhantomRowspans, sameGaps } from './sync'

export interface GapMetrics {
  marginTop: number
  marginBottom: number
  /** bleed the gap needs to reach the paper edges: the next page's side margins for
   *  block gaps, the host block's / cell's offset from the paper for inline and
   *  in-cell gaps (that offset includes paragraph indents) */
  marginLeft: number
  marginRight: number
  /** the next page's section side margins regardless of gap kind: where its
   *  header/footer strips belong (alignGapHfStrips); defaults to marginLeft/Right */
  sectionMarginLeft?: number
  sectionMarginRight?: number
  sectionMarginTop?: number
  /** the next page's left edge and width on the shared paper (differing-width
   *  documents center narrower pages); absent = the page spans the paper */
  pageLeft?: number
  pageWidth?: number
}

/** height of the gray inter-page band inside a page gap */
export const GAP_BAND = 28

export type GapKind = 'block' | 'inline' | 'table' | 'cut' | 'cell'

export function makeGapEl(m: GapMetrics, kind: GapKind, cols?: number): HTMLElement {
  const gap = notExported(document.createElement(kind === 'table' ? 'tr' : 'div'))
  gap.contentEditable = 'false'
  if (m.pageLeft !== undefined && m.pageWidth !== undefined) {
    gap.style.setProperty('--gap-page-x', `${m.pageLeft}px`)
    gap.style.setProperty('--gap-page-w', `${m.pageWidth}px`)
  }
  if (kind === 'cut') {
    // in-row table break cut point: zero-height dashed marker (takes no layout height, coordinate bookkeeping unchanged)
    gap.className = 'page-gap-cut'
    return gap
  }
  gap.style.height = `${m.marginBottom + GAP_BAND + m.marginTop}px`
  gap.style.setProperty('--gap-mb', `${m.marginBottom}px`)
  gap.style.setProperty('--gap-mt', `${m.marginTop}px`)
  // written even when zero: a page without a header push must clear the previous one
  if (m.sectionMarginTop !== undefined)
    gap.dataset.topPush = Math.max(0, m.marginTop - m.sectionMarginTop).toFixed(1)
  // the next page's own section side margins: a section whose margins differ from
  // the canvas' first section gets its header/footer strips placed on ITS text
  // column (alignGapHfStrips), not the cover's margin-less one. Every gap kind
  // carries them — inline/cell gaps' marginLeft is the host block's paper offset
  // (indent included), which is the wrong place for a strip
  gap.style.setProperty('--gap-ml', `${m.sectionMarginLeft ?? m.marginLeft}px`)
  gap.style.setProperty('--gap-mr', `${m.sectionMarginRight ?? m.marginRight}px`)
  if (kind === 'table') {
    // A real spanning cell is required here. Chromium's collapsed-border table
    // painting can leak the neighboring row's border/fill through a cell-less
    // display:table-row, leaving a colored remnant in the gray page gutter.
    gap.className = 'page-gap page-gap-inline page-gap-table'
    const cell = document.createElement('td')
    // colSpan must equal the table's real column count: a larger span widens the
    // column grid, and in a fixed-layout table WITHOUT a <colgroup> (AI-inserted
    // tables carry no colWidthsPct) Chromium then splits width:100% across all
    // phantom columns, collapsing every real cell to ~1px — which changes the
    // measured heights and sets off an endless remeasure/re-gap flicker loop
    cell.colSpan = Math.max(1, Math.round(cols ?? 1))
    cell.contentEditable = 'false'
    const fill = document.createElement('div')
    fill.className = 'page-gap-table-fill'
    cell.appendChild(fill)
    gap.appendChild(cell)
    return gap
  }
  gap.className =
    kind === 'cell'
      ? // in-cell gap (single-column in-row table cut): inline gap + opaque bands covering the cell's fill/borders
        'page-gap page-gap-inline page-gap-cell'
      : kind === 'inline'
        ? 'page-gap page-gap-inline'
        : 'page-gap'
  gap.style.marginLeft = `-${m.marginLeft}px`
  gap.style.marginRight = `-${m.marginRight}px`
  // inline-block (not block-level): avoids block-in-inline anonymous-box splitting,
  // which would re-apply text-indent/alignment on continuation lines and drift line
  // breaks; negative margins don't widen an inline-block, so width explicitly adds the bleed
  if (kind !== 'block') gap.style.width = `calc(100% + ${m.marginLeft + m.marginRight}px)`
  return gap
}

/** Page gap anchor: el = top-level page-leading block (inserted before it); pos = document position at a mid-paragraph/mid-table break */
export type PageGapSpec = {
  metrics: GapMetrics
  /** Previous page's bottom footnote areas (makes the positioned/sized elements, more than one in columns of vertical text) and their content signature (change triggers rebuild).
   *  Made only when the gap is drawn: a pass makes no elements for the pages that stay as they are */
  notes?: () => HTMLElement[]
  notesKey?: string
  /** Previous page's footer / next page's header (make the positioned .page-gap-hf elements) and their content signature */
  hfEls?: Array<() => HTMLElement>
  hfKey?: string
  /** w:tblHeader repetition: cloned header rows rendered right after a table gap
   *  (the slicing engine already reserved their height on the new page) */
  repeatHeaderEls?: HTMLElement[]
  /** In-row gap: a copy of the header grid at the bottom of the gap, with its
   *  reserved height below the next page's header/footer band. */
  repeatHeaderStrip?: { el: HTMLElement; height: number }
  repeatHeaderKey?: string
  /** Other cells that continue at an in-row gap share its height. */
  cellPeerPositions?: number[]
  /** mixed-column page above: pull the gap (and everything below) up over the
   *  vacated stacked-column space (negative margin-top, neutralized while measuring) */
  pullUp?: number
  /** slice boundary (gapless flow px) this gap opens; syncFloatShifts prefers it
   *  over the widget's DOM position (they differ at trailing float-spill pages) */
  boundaryY?: number
  /** table gaps: the host table's real column count (the spanning cell's colSpan
   *  must not widen the column grid — see makeGapEl) */
  cols?: number
} & (
  | {
      el: HTMLElement
      /** invisible spacer of this height instead of a page gap: the anchor
       *  paragraph of a split floating table skips the table's in-table gaps */
      carryPx?: number
      /** the room left above the turn, and what the block above it has of its own (`roomAtTurn`):
       *  the two blocks' margins would collapse, but not across a gap */
      room?: { abovePx: number; spaceAfterPx: number }
      /** the space before that the block shows at the top of its page; absent = its own margin */
      leadPx?: number
    }
  | { pos: number; kind?: Exclude<GapKind, 'block'> }
  | {
      /** A block moved into a column would take a gap inside it along. The gap follows
       *  the block, raised to the page end. Only paragraphs move their remaining lines. */
      after: HTMLElement
      bandOnly?: true
      raisePx: number
      /** the space its two neighbours would share without it (their margins would collapse) */
      joinPx: number
      tail: { pos: number; dx: number; dy: number } | null
    }
)

/** Rebuild all page gaps (an empty list clears them); each gap carries its own margins (sections differ) */
export function setPageGaps(
  view: EditorView,
  gaps: PageGapSpec[],
  /** first page's floating header images (later pages get theirs via their gap):
   *  a zero-height page-float-host widget that measurement/clones ignore
   *  (not page-gap: page-boundary consumers must not count it as a page) */
  firstPageEls?: { els: HTMLElement[]; key: string },
  batch?: LayoutBatch,
): void {
  const positions = new TopLevelPositions(view)
  const decos: Decoration[] = []
  if (firstPageEls?.els.length) {
    decos.push(
      Decoration.widget(
        0,
        () => {
          const wrap = document.createElement('div')
          wrap.className = 'page-float-host page-first-floats'
          wrap.contentEditable = 'false'
          for (const el of firstPageEls.els) wrap.appendChild(el)
          return wrap
        },
        { side: -1, key: `page-first-floats-${firstPageEls.key}` },
      ),
    )
  }
  let ordinal = -1
  for (const gap of gaps) {
    ordinal++
    const raisePx = 'after' in gap ? Math.round(gap.raisePx) : 0
    const joinPx = 'after' in gap ? gap.joinPx : 0
    const { metrics, notes, hfEls, repeatHeaderStrip } = gap
    const pullUp = gap.pullUp ?? 0
    let topPx = -pullUp
    if ('el' in gap && gap.room) {
      // collapses with the margin above it: the wider of the two, or their sum when negative
      const wanted = gap.room.abovePx - pullUp
      topPx = wanted < gap.room.spaceAfterPx ? wanted - gap.room.spaceAfterPx : wanted
    }
    let pos: number
    let kind: GapKind
    if ('el' in gap) {
      kind = 'block'
      try {
        let after: number
        const range = positions.of(gap.el)
        if (range) ({ from: pos, to: after } = range)
        else {
          const $inside = view.state.doc.resolve(view.posAtDOM(gap.el, 0))
          pos = $inside.before(1)
          after = $inside.after(1)
        }
        if (gap.carryPx !== undefined) {
          const carry = Math.round(gap.carryPx)
          decos.push(
            Decoration.widget(
              pos,
              () => {
                const div = notExported(document.createElement('div'))
                div.className = 'page-gap page-gap-carry'
                div.contentEditable = 'false'
                div.style.height = `${carry}px`
                return div
              },
              { side: -1, key: `page-gap-carry-${ordinal}-${carry}` },
            ),
          )
          continue
        }
        if (gap.leadPx !== undefined) {
          const lead = gap.leadPx.toFixed(1)
          const attrs = gap.leadPx > 0.5 ? { style: `--page-lead:${lead}px` } : {}
          decos.push(
            Decoration.node(
              pos,
              after,
              { class: 'page-break-lead', ...attrs },
              { key: `page-lead-${ordinal}-${lead}` },
            ),
          )
        }
      } catch {
        continue
      }
    } else if ('after' in gap) {
      const range = positions.of(gap.after)
      if (!range) continue
      pos = range.to
      kind = 'block'
      if (gap.tail) {
        const { pos: from, dx, dy } = gap.tail
        const next = gaps[ordinal + 1]
        const isLast = !(next && 'after' in next && next.after === gap.after)
        const to = isLast ? pos - 1 : next.tail!.pos
        const style = `--tail-dx:${dx.toFixed(1)}px;--tail-dy:${dy.toFixed(1)}px`
        if (isLast)
          decos.push(
            Decoration.node(
              range.from,
              range.to,
              { class: 'page-gap-cut-para', style },
              { key: `end ${style}` },
            ),
          )
        decos.push(
          Decoration.inline(
            from,
            to,
            { class: 'page-gap-tail', style },
            { key: style, dx, dy, inclusiveEnd: isLast },
          ),
        )
      }
      if (gap.bandOnly) continue
    } else {
      pos = gap.pos
      kind = gap.kind ?? 'inline'
    }
    // cols in the key: a table-structure edit must rebuild the spanning cell
    const mKey = `${metrics.marginTop},${metrics.marginBottom},${metrics.marginLeft},${metrics.marginRight},${Math.round(pullUp)},${topPx.toFixed(1)},${gap.cols ?? 0},${Math.round(metrics.pageLeft ?? -1)},${raisePx},${joinPx}`
    const height =
      metrics.marginBottom + GAP_BAND + metrics.marginTop + (repeatHeaderStrip?.height ?? 0)
    const gapNo = String(ordinal)
    decos.push(
      Decoration.widget(
        pos,
        () => {
          const el = makeGapEl(metrics, kind, gap.cols)
          el.dataset.gap = gapNo
          if (raisePx) el.style.setProperty('--gap-raise', `${raisePx}px`)
          if (joinPx) el.style.marginBottom = `-${joinPx}px`
          // margins don't apply to table-rows and cuts are zero-height markers;
          // tables inside mixed-column regions are out of scope anyway (v1)
          if (kind !== 'cut' && kind !== 'table') {
            if (topPx) el.style.marginTop = `${topPx}px`
            if (pullUp) el.dataset.pullUp = String(pullUp)
          }
          // table-row gaps position their notes and strips inside the absolutely-filled
          // cell (paper coordinates, alignTableGapFills); zero-height cut markers carry none
          const fill =
            kind === 'table' ? el.querySelector<HTMLElement>('.page-gap-table-fill') : null
          let band = fill ?? el
          if (repeatHeaderStrip) {
            const headerHeight = repeatHeaderStrip.height
            el.style.height = `${height}px`
            // Keep the gray band and the next page's paper edge at their usual Y.
            el.style.setProperty('--gap-mt', `${metrics.marginTop + headerHeight}px`)
            band = document.createElement('div')
            band.style.position = 'absolute'
            band.style.inset = `0 0 ${headerHeight}px`
            el.append(band, repeatHeaderStrip.el)
          }
          if (notes) band.append(...notes())
          if (hfEls && kind !== 'cut') band.append(...hfEls.map((make) => make()))
          return el
        },
        {
          side: -1,
          // keyed by page ordinal, NOT pos: edits above a gap shift its mapped
          // position without changing the page, so an ordinal key lets sameGaps
          // skip the dispatch entirely and lets PM reuse the widget DOM when a
          // dispatch does happen
          // full kind, not kind[0]: 'cut' and 'cell' would collide and skip the rebuild
          key: `page-gap-${kind}-${ordinal}-${mKey}${gap.notesKey ? `-${gap.notesKey}` : ''}${gap.hfKey ? `-${gap.hfKey}` : ''}${repeatHeaderStrip ? `-${gap.repeatHeaderKey}` : ''}`,
        },
      ),
    )
    for (const peerPos of gap.cellPeerPositions ?? []) {
      decos.push(
        Decoration.widget(
          peerPos,
          () => {
            const spacer = notExported(document.createElement('span'))
            spacer.className = 'page-gap-cell-spacer'
            spacer.contentEditable = 'false'
            spacer.style.height = `${height}px`
            return spacer
          },
          { side: -1, key: `page-gap-cell-spacer-${ordinal}-${height}` },
        ),
      )
    }
    // repeated header rows (w:tblHeader) directly after the table gap: one widget per
    // cloned tr, side 0 so they land between the gap (side -1) and the split row
    if (kind === 'table' && gap.repeatHeaderEls?.length) {
      gap.repeatHeaderEls.forEach((rowEl, i) => {
        decos.push(
          Decoration.widget(pos, () => notExported(rowEl), {
            side: 0,
            key: `page-gap-rh-${gapNo}-${i}-${gap.repeatHeaderKey ?? ''}`,
          }),
        )
      })
    }
  }
  const next = DecorationSet.create(view.state.doc, decos)
  const prev = key.getState(view.state)
  if (!prev || !sameGaps(prev, next)) {
    if (batch) batch.set(key, next)
    else view.dispatch(view.state.tr.setMeta(key, next).setMeta('addToHistory', false))
  }
  const finish = () => {
    // not in the gap's key: an edit moves the boundary of every page below it, and a gap drawn
    // anew for that alone costs its page's layout
    for (const el of view.dom.querySelectorAll<HTMLElement>('[data-gap]')) {
      const boundaryY = gaps[Number(el.dataset.gap)]?.boundaryY
      if (boundaryY === undefined) delete el.dataset.boundaryY
      else el.dataset.boundaryY = boundaryY.toFixed(1)
    }
    bridgePhantomRowspans(view)
  }
  if (batch) batch.then(finish)
  else finish()
}

/** Enter or leave the pagination's natural-flow measuring state (`.measuring-natural`
 *  hides the page-gap widgets). Merged cells span their own rows while the phantom rows
 *  are hidden, so the rowspans are bridged again on every change (docs-word-fidelity.md, 9). */
export function setMeasuringNatural(view: EditorView, on: boolean): void {
  const dom = view.dom as HTMLElement
  if (dom.classList.contains('measuring-natural') === on) return
  dom.classList.toggle('measuring-natural', on)
  bridgePhantomRowspans(view)
}

/** DOM-only rowspan bridging over the phantom rows (syncPhantomRowspans); observer
 *  paused so PM never re-parses the mutated cells (a reparse would wipe cell attrs
 *  that don't round-trip through DOM). */
function bridgePhantomRowspans(view: EditorView): void {
  const obs = (view as unknown as { domObserver?: { stop(): void; start(): void } }).domObserver
  obs?.stop()
  try {
    syncPhantomRowspans(view.dom as HTMLElement)
  } finally {
    obs?.start()
  }
}

/** Line top of a cut anchor (screen px); falls back to the parent element's top. */
function anchorTop(a: LineAnchor): number | null {
  if (a.node instanceof Element) return a.node.getBoundingClientRect().top
  if (a.node.length > 0) {
    const range = anchorRange()
    range.setStart(a.node, Math.min(a.charOffset, a.node.length - 1))
    range.setEnd(a.node, Math.min(a.charOffset + 1, a.node.length))
    for (const r of range.getClientRects()) if (r.height > 0) return r.top
  }
  return a.node.parentElement?.getBoundingClientRect().top ?? null
}

/**
 * Cut markers whose anchor lives in a non-PM-addressable subtree (the read-only
 * nested-table NodeView renders arbitrarily deep tables as one PM node): a widget
 * decoration would collapse to the node's start position, stacking every page gap
 * at one spot. Draw them as zero-height absolute overlays on the page wrap instead
 * (no layout height, matching the multi-cell in-row cut markers).
 * Page turns no line starts at (a blank row bottom, a picture the cut crosses, the
 * tail of a last empty paragraph) come here too, as an element anchor with `dy`.
 */
export function syncCutOverlays(
  wrap: HTMLElement,
  anchors: LineAnchor[],
  zoomFactor: number,
): void {
  let layer = wrap.querySelector(':scope > .page-cut-overlays') as HTMLElement | null
  if (anchors.length === 0) {
    layer?.remove()
    return
  }
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'page-cut-overlays'
    wrap.appendChild(layer)
  }
  layer.textContent = ''
  const wrapTop = wrap.getBoundingClientRect().top
  for (const a of anchors) {
    const top = anchorTop(a)
    if (top == null) continue
    const el = document.createElement('div')
    el.className = 'page-gap-cut page-cut-overlay'
    el.style.top = `${(top - wrapTop) / zoomFactor + (a.dy ?? 0)}px`
    layer.appendChild(el)
  }
}
