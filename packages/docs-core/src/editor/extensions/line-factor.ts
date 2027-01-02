// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { appendsAtEnd, touchedTopLevelBlocks } from '../touched-blocks'
import {
  autospaceBoundaries,
  autospacePadBetween,
  codePointLengthAt,
  hangulSpaceOffsets,
  SIMSUN_GAP_CHAR_RE,
  simsunGapLineFactor,
  strutFontCss,
  textHasCjk,
  justifySymbolRanges,
  textHasHangul,
  cssSimsunGapLineExpr,
} from '../../line-metrics'
import {
  isSpaceOnlyParagraph,
  explicitStrutHalfPoints,
  paraDeclaredFontFamily,
  eaStrutClass,
  ownSpaceBeforePt,
  paraLineFactor,
  type RunFactorRange,
  perLineFactors,
} from './block-attrs'

/**
 * Real multilevel numbering: compute each list item's marker in document order per the
 * numbering.xml definitions (1. / a. / 1.1 / Chinese numerals, …), attach a data-marker
 * attribute via node decoration, and display with CSS.
 * defs are written into storage by App when a document is opened/re-parsed; items without a definition fall back to CSS counters.
 */
// ── Live line-height factor + strut font-size ────────────────────────────────
// blockAttrs bakes --doc-line-factor and the strut font-size into toDOM output,
// but ProseMirror reuses a block's DOM while typing (sameMarkup ignores content),
// so a block edited after creation keeps its creation-time values until
// save/reopen. These node decorations recompute both from the live content on
// every doc change; unchanged nodes are structurally shared, so the WeakMap
// makes a pass cheap. Dropping font-size from a decoration removes the baked
// value too (ProseMirror's patchAttributes calls style.removeProperty for every
// property named in the previous decoration style).

const LINE_FACTOR_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])
const lineFactorCache = new WeakMap<
  PmNode,
  { style: string; cls?: string; runs?: RunFactorRange[] }
>()

const autospaceRangesCache = new WeakMap<PmNode, Array<{ from: number; to: number }>>()

const simsunGapCache = new WeakMap<PmNode, Array<{ from: number; to: number }>>()

/** ranges (relative to the block's content start) of ・/〜 in SimSun-substituted runs */
function simsunGapRanges(node: PmNode): Array<{ from: number; to: number }> {
  let ranges = simsunGapCache.get(node)
  if (ranges === undefined) {
    const found: Array<{ from: number; to: number }> = []
    let offset = 0
    node.forEach((child) => {
      if (child.isText && child.text && SIMSUN_GAP_CHAR_RE.test(child.text)) {
        const mark = child.marks.find((m) => m.type.name === 'docTextStyle')
        const family =
          mark?.attrs.eaSlotEmpty === true
            ? null
            : ((mark?.attrs.font ?? mark?.attrs.fontAscii) as string | null | undefined)
        if (family && simsunGapLineFactor(family) !== null) {
          for (let i = 0; i < child.text.length; i++) {
            if (SIMSUN_GAP_CHAR_RE.test(child.text[i])) {
              found.push({ from: offset + i, to: offset + i + 1 })
            }
          }
        }
      }
      offset += child.nodeSize
    })
    ranges = found
    simsunGapCache.set(node, ranges)
  }
  return ranges
}

/**
 * ranges (relative to the block's content start) of the character after each
 * CJK-Latin pad boundary; that character carries the pad margin (.doc-autospace-pad)
 */
function autospaceRanges(node: PmNode): Array<{ from: number; to: number }> {
  let ranges = autospaceRangesCache.get(node)
  if (ranges === undefined) {
    const found: Array<{ from: number; to: number }> = []
    let offset = 0
    let prevText = '' // reset by non-text inlines: pads need direct adjacency
    node.forEach((child) => {
      if (child.isText && child.text) {
        const text = child.text
        const cuts = autospaceBoundaries(text)
        if (autospacePadBetween(prevText, text)) cuts.unshift(0)
        for (const i of cuts) {
          found.push({ from: offset + i, to: offset + i + codePointLengthAt(text, i) })
        }
        prevText = text
      } else {
        prevText = ''
      }
      offset += child.nodeSize
    })
    ranges = found
    autospaceRangesCache.set(node, ranges)
  }
  return ranges
}

const hangulSpaceCache = new WeakMap<PmNode, Array<{ from: number; to: number }>>()

/** ranges (relative to the block's content start) of spaces with a hangul neighbour (.doc-hangul-space) */
function hangulSpaceRanges(node: PmNode): Array<{ from: number; to: number }> {
  let ranges = hangulSpaceCache.get(node)
  if (ranges === undefined) {
    const found: Array<{ from: number; to: number }> = []
    if (textHasHangul(node.textContent)) {
      const parts: Array<{ text: string; offset: number }> = []
      let offset = 0
      node.forEach((child) => {
        // non-text inlines break adjacency, like the autospace pads
        parts.push({ text: child.isText && child.text ? child.text : '', offset })
        offset += child.nodeSize
      })
      parts.forEach((part, k) => {
        const prev = parts[k - 1]?.text ?? ''
        const next = parts[k + 1]?.text ?? ''
        for (const i of hangulSpaceOffsets(part.text, prev, next)) {
          found.push({ from: part.offset + i, to: part.offset + i + 1 })
        }
      })
    }
    ranges = found
    hangulSpaceCache.set(node, ranges)
  }
  return ranges
}

/** blocks hosting a front/behind picture are its positioning origin (styles.css .doc-anchor-origin) */
const anchorOriginCache = new WeakMap<PmNode, boolean>()
function hostsAnchoredPicture(node: PmNode): boolean {
  let hosts = anchorOriginCache.get(node)
  if (hosts === undefined) {
    hosts = false
    node.descendants((child) => {
      if (
        child.type.name === 'docInlineImage' &&
        (child.attrs.wrap === 'front' || child.attrs.wrap === 'behind')
      ) {
        hosts = true
      }
      return !hosts
    })
    anchorOriginCache.set(node, hosts)
  }
  return hosts
}

function lineFactorDecos(doc: PmNode): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => pushLineFactorDecos(node, pos, decos))
  return DecorationSet.create(doc, decos)
}

/**
 * Only the touched top-level blocks recompute; every other block's
 * decorations ride the mapping. Decorations are a pure function of the block
 * node, so the result equals a full rebuild — without DecorationSet.create's
 * scan of every span for every top-level block, which made each edit or
 * streamed chunk cost (blocks × decorations) on long documents.
 */
function updateLineFactorDecos(old: DecorationSet, tr: Transaction): DecorationSet {
  const { doc } = tr
  const touched = touchedTopLevelBlocks(tr)
  if (!touched) return lineFactorDecos(doc)
  // streamed tail chunks: mapping the whole set walked every decoration per chunk
  let set = appendsAtEnd(tr) ? old : old.map(tr.mapping, doc)
  const decos: Decoration[] = []
  for (const offset of touched) {
    const node = doc.nodeAt(offset)
    if (!node) continue
    const end = offset + node.nodeSize
    // find() also returns neighbours that merely touch the boundary
    const stale = set.find(offset, end).filter((d) => d.from >= offset && d.to <= end)
    if (stale.length) set = set.remove(stale)
    if (pushLineFactorDecos(node, offset, decos)) {
      node.descendants((child, pos) => pushLineFactorDecos(child, offset + 1 + pos, decos))
    }
  }
  return decos.length ? set.add(doc, decos) : set
}

/** content offsets of the leading soft breaks that carry their own run size */
function leadingSizedBreaks(node: PmNode): number[] {
  const offsets: number[] = []
  for (let i = 0, off = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (child.type.name !== 'hardBreak' || child.attrs.pageBreak || child.attrs.colBreak) break
    if (child.marks.some((m) => m.type.name === 'docTextStyle' && m.attrs.sizeHalfPoints != null))
      offsets.push(off)
    off += child.nodeSize
  }
  return offsets
}

/**
 * Word: an equation alone in its paragraph is a display one (docs-word-fidelity.md, 6). Not in
 * a list item, whose marker could wrap onto a line of its own
 */
function pushDisplayMath(node: PmNode, pos: number, decos: Decoration[]): void {
  if (node.childCount !== 1 || node.firstChild!.type.name !== 'docInlineMath') return
  if (node.type.name === 'docListItem') return
  decos.push(
    Decoration.node(pos, pos + node.nodeSize, { class: 'doc-math-alone' }),
    Decoration.node(pos + 1, pos + 2, {}, { displayMath: true }),
  )
}

/** A column break first or last in its paragraph adds no line; CSS cannot tell, as text before
 *  or behind an element does not count for :first-child and :last-child. Alone it keeps its line:
 *  a paragraph without height would not be measured, and the break with it. */
function pushColumnBreakEnds(node: PmNode, pos: number, decos: Decoration[]): void {
  const { firstChild, lastChild } = node
  if (firstChild?.attrs.colBreak && node.childCount > 1)
    decos.push(Decoration.node(pos + 1, pos + 2, { class: 'doc-col-br-first' }))
  const end = pos + node.nodeSize - 1
  if (lastChild?.attrs.colBreak)
    decos.push(Decoration.node(end - 1, end, { class: 'doc-col-br-last' }))
}

/** decorations of one node; returns whether to descend into its children */
function pushLineFactorDecos(node: PmNode, pos: number, decos: Decoration[]): boolean {
  if (!LINE_FACTOR_BLOCKS.has(node.type.name)) return true
  pushDisplayMath(node, pos, decos)
  pushColumnBreakEnds(node, pos, decos)
  // Word sizes a line holding only a w:br by the break run; a block wrapper
  // keeps the paragraph strut (and shared enclosing marks) off that line
  for (const off of leadingSizedBreaks(node)) {
    decos.push(
      Decoration.inline(pos + 1 + off, pos + 2 + off, { nodeName: 'span', class: 'doc-br-line' }),
    )
  }
  // a class decoration instead of a stylesheet :has(): Blink's :has()
  // invalidation crashed the renderer (OOM) on long picture-heavy documents
  if (hostsAnchoredPicture(node)) {
    const before = ownSpaceBeforePt(node.attrs)
    decos.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: 'doc-anchor-origin',
        ...(before ? { style: `--doc-space-above:${before}pt` } : {}),
      }),
    )
  }
  if (node.textContent && !isSpaceOnlyParagraph(node)) {
    let cached = lineFactorCache.get(node)
    if (cached === undefined) {
      const perLine = perLineFactors(node)
      let style = `--doc-line-factor:${perLine ? perLine.strut : paraLineFactor(node)}`
      let cls: string | undefined
      const fam = paraDeclaredFontFamily(node)
      if (fam) style += `;font-family:${fam}`
      else cls = eaStrutClass(node)
      const strut = explicitStrutHalfPoints(node)
      if (strut) style += `;${strutFontCss(strut).join(';')}`
      cached = { style, ...(cls ? { cls } : {}), ...(perLine ? { runs: perLine.runs } : {}) }
      lineFactorCache.set(node, cached)
    }
    decos.push(
      Decoration.node(pos, pos + node.nodeSize, {
        style: cached.style,
        ...(cached.cls ? { class: cached.cls } : {}),
      }),
    )
    if (cached.runs) {
      for (const r of cached.runs) {
        decos.push(
          Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, {
            class: 'doc-run-lf',
            style: r.style,
          }),
        )
      }
    }
    if (node.attrs.autoSpace !== false) {
      for (const r of autospaceRanges(node)) {
        decos.push(
          Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, { class: 'doc-autospace-pad' }),
        )
      }
    }
    for (const r of hangulSpaceRanges(node)) {
      decos.push(Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, { class: 'doc-hangul-space' }))
    }
    // ・/〜 in SimSun-substituted runs: Word lifts the whole line to 1.7143 ×
    // size (probe 2026-08-13); a taller inline strut reproduces the row lift.
    // exact lineRule pins the line, so no lift there.
    if (node.attrs.lineRule !== 'exact') {
      const ranges = simsunGapRanges(node)
      if (ranges.length > 0) {
        const m =
          Number(node.attrs.lineSpacing) ||
          (node.attrs.lineRule === 'auto' && node.attrs.lineRawTwips
            ? Number(node.attrs.lineRawTwips) / 240
            : 1)
        const gapStyle = `line-height:${cssSimsunGapLineExpr(m)}`
        for (const r of ranges) {
          decos.push(Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, { style: gapStyle }))
        }
      }
    }
    // symbols Chromium justifies like ideographs stay unstretched in non-CJK
    // paragraphs (Word stretches only their spaces); CJK paragraphs keep
    // Chromium's inter-ideograph distribution around them
    if (
      (node.attrs.align === 'justify' || node.attrs.align === 'distribute') &&
      !textHasCjk(node.textContent)
    ) {
      for (const r of justifySymbolOffsets(node)) {
        decos.push(
          Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, { class: 'doc-justify-symbol' }),
        )
      }
    }
  }
  return false
}

/** ranges (relative to the block's content start) of Chromium's justification symbols */
function justifySymbolOffsets(node: PmNode): Array<{ from: number; to: number }> {
  const found: Array<{ from: number; to: number }> = []
  let offset = 0
  node.forEach((child) => {
    if (child.isText && child.text) {
      for (const r of justifySymbolRanges(child.text)) {
        found.push({ from: offset + r.from, to: offset + r.to })
      }
    }
    offset += child.nodeSize
  })
  return found
}

export const LineFactorExtension = Extension.create({
  name: 'lineFactorLive',
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>('lineFactorLive')
    const editor = this.editor
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_config, state) => lineFactorDecos(state.doc),
          apply: (tr, old) => {
            if (tr.getMeta(key)) return lineFactorDecos(tr.doc)
            if (!tr.docChanged) return old
            // inserting pad widgets next to an active IME composition aborts it;
            // keep the old set mapped and refresh on compositionend
            if (editor?.view?.composing) return old.map(tr.mapping, tr.doc)
            return updateLineFactorDecos(old, tr)
          },
        },
        props: {
          decorations(state) {
            return key.getState(state)
          },
          handleDOMEvents: {
            compositionend: (view) => {
              window.setTimeout(() => {
                if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true))
              })
              return false
            },
          },
        },
      }),
    ]
  },
})
