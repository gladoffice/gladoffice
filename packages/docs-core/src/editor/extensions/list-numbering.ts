// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { DOMSerializer, type Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { containsNode, localEditBlocks, touchedNeedsRecompute } from '../local-edit'
import { cssFontName, symbolBulletLinePt } from '../../line-metrics'
import { hexColor } from '../text-color'
import type {
  NumberingDef,
  NumberingLevel,
  Run,
  StrayIndent,
  StyleDisplay,
  TabStop,
} from '@gladoffice/docx-engine'
import { headingLevelOf, writtenLevel } from '../headings'
import { computeListMarkerInfos, markerTabAdvance, type ListItemRef } from '../numbering'
import { symbolFontCovers } from '../../font-check'
import { darkPageColor } from '../dark-page'
import { notExported } from '../not-exported'
import { revisionDisplayState } from '../marks'
import { blockAttrs, type DomSpec } from './block-attrs'
import type { ListNumberingStorage } from './block-nodes'

function firstRunFontAscii(node: PmNode): string | null {
  let font: string | null = null
  node.descendants((child) => {
    if (font !== null) return false
    if (child.isText) {
      const mark = child.marks.find((m) => m.type.name === 'docTextStyle')
      font = ((mark?.attrs.fontAscii ?? mark?.attrs.font) as string | null) ?? null
      return false
    }
    return true
  })
  return font
}

function firstRunSizeHalfPoints(node: PmNode): number | null {
  let sz: number | null = null
  node.descendants((child) => {
    if (sz !== null) return false
    if (child.isText) {
      const mark = child.marks.find((m) => m.type.name === 'docTextStyle')
      sz = (mark?.attrs.sizeHalfPoints as number | null) ?? null
      return false
    }
    return true
  })
  return sz
}

/** the markLook attribute, read */
type MarkerLook = { bold?: boolean; italic?: boolean; color?: string }

/** the font the ::before marker actually inherits: the item's [data-style] rule,
 *  else the .doc-page baseline (Normal / docDefaults) — same chain as doc-style-css */
function markerParagraphFont(
  styleId: unknown,
  storage: ListNumberingStorage,
): { family: string; sizeHalf: number; bold: boolean } {
  const style = typeof styleId === 'string' ? storage.styles?.get(styleId)?.display : undefined
  let normal: StyleDisplay | undefined
  for (const info of storage.styles?.values() ?? []) {
    if (info.isDefault && info.type === 'paragraph' && info.display) {
      normal = info.display
      break
    }
  }
  const dd = storage.docDefaults
  return {
    // ascii slot first: dual-slot font-family rules put the Latin face first,
    // and markers are Latin/digit text
    family:
      style?.fontAscii ??
      style?.font ??
      normal?.fontAscii ??
      dd?.asciiFont ??
      normal?.font ??
      dd?.eastAsiaFont ??
      'Calibri',
    sizeHalf: style?.sizeHalfPoints ?? normal?.sizeHalfPoints ?? dd?.sizeHalfPoints ?? 20,
    bold: style?.bold ?? normal?.bold ?? dd?.bold ?? false,
  }
}

let markerMeasureCtx: CanvasRenderingContext2D | null | undefined
/** marker advance in twips via canvas metrics; null in DOM-less test envs */
function measureMarkerTwips(
  text: string,
  family: string,
  sizePt: number,
  bold: boolean,
): number | null {
  if (markerMeasureCtx === undefined) {
    try {
      markerMeasureCtx = document.createElement('canvas').getContext('2d')
    } catch {
      markerMeasureCtx = null
    }
  }
  if (!markerMeasureCtx) return null
  const weight = bold ? '600 ' : ''
  markerMeasureCtx.font = `${weight}${(sizePt * 4) / 3}px "${family.replaceAll('"', '')}", Calibri, sans-serif`
  const w = markerMeasureCtx.measureText(text).width
  return Number.isFinite(w) && w > 0 ? Math.round(w * 15) : null
}

export const MARKER_NATURAL_LINE_HEIGHT =
  '--li-marker-lh:calc(var(--doc-line-factor,1.2) * 1em * var(--doc-line-mult,1))'

/** text-font substitutes draw solid round bullets smaller than the Word symbol glyph
 *  (glyph-box ratios: Symbol bullet 0.29em vs Arial 0.25em; Wingdings circle 0.58em vs Arial 0.43em) */
const SUBSTITUTE_BULLET_SCALE: Record<string, number> = { '•': 1.25, '●': 1.35 }

/** substitute glyph for a symbol-font bullet: pin a Latin font (CJK fallback draws ・) and
 *  compensate its smaller bullet; --li-marker-lh:0 keeps the scaled em box from stretching the line */
export function substituteMarkerStyles(text: string): string[] {
  const styles = [`--li-marker-font:Arial,'Helvetica Neue',sans-serif`]
  const scale = SUBSTITUTE_BULLET_SCALE[text]
  if (scale) styles.push(`--li-marker-scale:${scale}`, '--li-marker-lh:0')
  return styles
}

/** Word clips cell content at the cell's text area: a marker whose box ends before it
 *  (hanging deeper than the start indent) is never seen; ~0.5em stands in for the glyph advance.
 *  Centered / end-aligned lines shift the marker back inside, so only start-aligned items apply. */
function markerClippedByCell(
  doc: PmNode,
  pos: number,
  attrs: Record<string, unknown>,
  level: NumberingLevel,
  szHalfPoints: number,
): boolean {
  const align = attrs.align as string | null | undefined
  const startSide = attrs.bidi || attrs.bidiInferred ? 'right' : 'left'
  if (align && align !== startSide && align !== 'justify' && align !== 'distribute') return false
  const $pos = doc.resolve(pos)
  let inCell = false
  for (let d = $pos.depth; d > 0 && !inCell; d--) {
    const name = $pos.node(d).type.name
    inCell = name === 'docTableCell' || name === 'docTableHeader'
  }
  if (!inCell) return false
  const left =
    attrs.indentLeft != null
      ? Number(attrs.indentLeft)
      : (level.indentLeft ?? 792 + 432 * Number(attrs.ilvl || 0))
  const firstLine = specialIndentTw(attrs, level) ?? -360
  return left + firstLine + szHalfPoints * 5 <= 0
}

/**
 * Word merges w:ind per attribute: the paragraph's own firstLine/hanging (an
 * explicit firstLine="0" included) replaces the level's special indent.
 * null = the level carries no indent; inherit the style or default to zero.
 */
function specialIndentTw(attrs: Record<string, unknown>, level: NumberingLevel): number | null {
  if (attrs.indentFirstLine != null) return Number(attrs.indentFirstLine)
  if (level.hanging) return -level.hanging
  return level.firstLine ?? (level.indentLeft !== undefined ? 0 : null)
}

function cssString(text: string): string {
  return `"${text.replace(/["\\]/g, '\\$&')}"`
}

/** custom tab stop positions (twips) the marker tab can land on: style chain + direct,
 *  direct w:val="clear" removing the style's stop at that position */
function paragraphTabStops(
  attrs: Record<string, unknown>,
  storage: ListNumberingStorage,
): number[] {
  const styleStops =
    typeof attrs.styleId === 'string'
      ? (storage.styles?.get(attrs.styleId)?.display?.tabStops ?? [])
      : []
  let direct: TabStop[] = []
  if (typeof attrs.tabStops === 'string') {
    try {
      const parsed: unknown = JSON.parse(attrs.tabStops)
      if (Array.isArray(parsed)) direct = parsed as TabStop[]
    } catch {
      /* malformed attr: no direct stops */
    }
  }
  const cleared = new Set(direct.filter((t) => t.val === 'clear').map((t) => t.pos))
  return [...styleStops.filter((t) => !cleared.has(t.pos)), ...direct]
    .filter((t) => t.val !== 'clear' && t.val !== 'bar' && !t.rel)
    .map((t) => t.pos)
}

/** the stray line's list geometry in docListItem attr shape (its w:ind is the anchor paragraph's) */
/** the paragraph's direct w:lineRule, else its style's (strays carry no direct spacing) */
function effectiveLineRule(
  nodeAttrs: Record<string, unknown>,
  storage: ListNumberingStorage,
): string | undefined {
  if (nodeAttrs.lineRule != null || nodeAttrs.lineRawTwips != null) {
    return (nodeAttrs.lineRule as string | null) ?? 'auto'
  }
  return storage.styles?.get(String(nodeAttrs.styleId ?? ''))?.display?.lineRule
}

function strayGeometryAttrs(node: PmNode): Record<string, unknown> {
  const ind = node.attrs.strayIndent as StrayIndent | null
  return {
    indentLeft: ind?.leftTwips ?? null,
    indentFirstLine: ind?.firstLineTwips ?? null,
    styleId: node.attrs.strayStyleId,
    ilvl: (node.attrs.strayList as ListItemRef).ilvl,
  }
}

/** the anchor paragraph's own empty line, laid out like any paragraph; the
 *  picture block ahead of it already carries the paragraph's page break */
/** spacing / line-rule declarations of an anchor line spec for the stray line
 *  (indent and alignment come from the stray's own attrs; fonts from its runs) */
const STRAY_LINE_PROPS = new Set([
  'margin-top',
  'margin-bottom',
  'line-height',
  '--doc-lh-cap',
  '--doc-line-mult',
  '--doc-line-factor',
  '--doc-grid-pitch',
  'font-size',
])
const STRAY_LINE_CLASSES = new Set(['doc-lh-fixed', 'doc-nosnap', 'sp-auto-b', 'sp-auto-a'])

export function strayLineCss(spec: DomSpec, strayAttrs: Record<string, string>): string {
  const attrs = spec[1] as Record<string, string>
  for (const cls of (attrs.class ?? '').split(' ')) {
    if (STRAY_LINE_CLASSES.has(cls)) strayAttrs.class += ` ${cls}`
  }
  return (attrs.style ?? '')
    .split(';')
    .filter((decl) => STRAY_LINE_PROPS.has(decl.slice(0, decl.indexOf(':')).trim()))
    .join(';')
}

/** Chromium expands a tab to the next multiple of tab-size from the content
 *  edge, so the first custom stop past the indent sizes that grid: exact for the
 *  one-stop operator rows PDF converters emit, a plain grid beyond it */
export function strayTabCss(line: Record<string, unknown>, ind: StrayIndent | null): string {
  let stops: TabStop[] = []
  if (typeof line.tabStops === 'string') {
    try {
      const parsed: unknown = JSON.parse(line.tabStops)
      if (Array.isArray(parsed)) stops = parsed as TabStop[]
    } catch {
      /* malformed attr: default grid */
    }
  }
  const left = ind?.leftTwips ?? (typeof line.indentLeft === 'number' ? line.indentLeft : 0)
  const next = stops
    .filter((s) => s.val !== 'clear' && s.val !== 'bar' && !s.rel && s.pos > left)
    .map((s) => s.pos)
    .sort((a, b) => a - b)[0]
  return `white-space:pre-wrap;tab-size:${((next ?? left + 720) - left) / 20}pt`
}

export function anchorLineSpec(line: Record<string, unknown>): DomSpec {
  const attrs = blockAttrs({
    attrs: { ...line, docxIndex: null, pageBreakBefore: false },
    textContent: '',
  })
  delete attrs['data-para']
  attrs.class = `${attrs.class ? `${attrs.class} ` : ''}doc-anchor-line`
  // w:br w:clear: the paragraph's line resumes below the floats on that side
  if (line.clear) {
    const clear = line.clear === 'all' ? 'both' : String(line.clear)
    attrs.style = `${attrs.style ? `${attrs.style};` : ''}clear:${clear}`
  }
  return ['p', attrs, ['br']]
}

/**
 * A side-wrapped anchor block gets its paragraph's own empty line, unless the
 * paragraph's text already shows beside the box (its stray runs are that line:
 * a second, empty one pushed 08-textboxes-shapes' callout 17 pt below Word).
 */
export function sideAnchorLine(attrs: Record<string, unknown>): Record<string, unknown> | null {
  const line = attrs.anchorLine as Record<string, unknown> | null
  if (!line || attrs.invisibleMarker) return null
  if (!/-(?:left|right)$/.test(String(attrs.imageWrap ?? ''))) return null
  return (attrs.strayRuns as unknown[] | null)?.length ? null : line
}

/**
 * Word keeps the anchor paragraph's own (empty) line beside a side-wrapped
 * picture. The image block is the CSS float itself, so the line is a
 * display-only block widget right after it (never serialized).
 */
export const AnchorLineExtension = Extension.create({
  name: 'anchorLine',
  addProseMirrorPlugins() {
    const build = (doc: PmNode): DecorationSet => {
      const decos: Decoration[] = []
      doc.descendants((node, pos) => {
        if (node.type.name !== 'docProtected') return true
        const line = sideAnchorLine(node.attrs)
        if (line) {
          decos.push(
            Decoration.widget(
              pos + node.nodeSize,
              () =>
                notExported(
                  DOMSerializer.renderSpec(document, anchorLineSpec(line) as never)
                    .dom as HTMLElement,
                ),
              { side: -1, key: `anchor-line-${String(node.attrs.docxIndex)}` },
            ),
          )
        }
        return false
      })
      return DecorationSet.create(doc, decos)
    }
    return [
      new Plugin({
        state: {
          init: (_, state) => build(state.doc),
          apply: (tr, old) => {
            if (!tr.docChanged) return old
            // a local edit outside every anchored textbox block keeps the widgets
            const touched = localEditBlocks(tr)
            if (!touched) return build(tr.doc)
            const mapped = old.map(tr.mapping, tr.doc)
            // anchored textbox blocks also live inside table cells
            return touchedNeedsRecompute(tr, touched, mapped, (node) =>
              containsNode(node, (n) => n.type.name === 'docProtected'),
            )
              ? build(tr.doc)
              : mapped
          },
        },
        props: {
          decorations(state) {
            return this.getState(state)
          },
        },
      }),
    ]
  },
})

export const ListNumberingExtension = Extension.create<object, ListNumberingStorage>({
  name: 'listNumbering',
  addStorage() {
    return { defs: new Map<string, NumberingDef>() }
  },
  addProseMirrorPlugins() {
    const storage = this.storage
    const compute = (doc: PmNode): DecorationSet | null => {
      if (storage.defs.size === 0) return null
      const refs: ListItemRef[] = []
      const nodes: Array<{ pos: number; node: PmNode }> = []
      const { mode, balloons } = revisionDisplayState
      const original = mode === 'original'
      const hides = original
        ? 'ins'
        : mode === 'simple' || mode === 'none' || balloons
          ? 'del'
          : null
      const decos: Decoration[] = []
      doc.descendants((node, pos) => {
        // a table row or cell the view hides takes no number (styles.css, revision display mode)
        const kind = (node.attrs.rowRevision ?? node.attrs.cellRevision)?.kind
        if (kind && kind === hides) return false
        if (node.type.name === 'docListItem') {
          const level = headingLevelOf('docListItem', node.attrs, storage.styles)
          // a numbered heading is drawn as a list item; screen readers, PDF bookmarks and
          // the HTML export know it by this (shownHeadingLevel)
          if (level) {
            const attrs = { role: 'heading', 'aria-level': String(writtenLevel(level)) }
            decos.push(Decoration.node(pos, pos + node.nodeSize, attrs))
          }
          // Original shows the document as if every change were rejected: a deleted or
          // moved-away item is back in the sequence, an inserted or moved-here one is gone
          // (an empty data-marker also keeps the CSS counter fallback off it)
          if (original && node.attrs.paraMarkIns) {
            decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-marker': '' }))
            return false
          }
          const deleted = !original && !!node.attrs.paraMarkDel
          refs.push({
            numId: (node.attrs.numId as string | null) ?? null,
            ilvl: Number(node.attrs.ilvl) || 0,
            ...(deleted ? { deleted: true } : {}),
          })
          nodes.push({ pos, node })
          return false
        }
        // numbered anchor paragraph of a textbox block: Word keeps it in the
        // sequence, and its stray line shows the marker
        const strayList =
          node.type.name === 'docProtected' ? (node.attrs.strayList as ListItemRef | null) : null
        if (strayList) {
          refs.push({ numId: strayList.numId, ilvl: strayList.ilvl })
          nodes.push({ pos, node })
          return false
        }
        return true
      })
      if (refs.length === 0 && decos.length === 0) return null
      const markers = computeListMarkerInfos(refs, storage.defs)
      markers.forEach((marker, i) => {
        if (marker === null) return
        const styles: string[] = []
        let text = marker.text
        if (marker.symbolFont && marker.symbolChar) {
          if (symbolFontCovers(marker.symbolFont, marker.symbolChar)) {
            text = marker.symbolChar
            styles.push(`--li-marker-font:"${marker.symbolFont}"`)
          } else styles.push(...substituteMarkerStyles(text))
        }
        // a protected node's decoration lands on the wrapper, out of attr()'s reach for
        // the inner stray line: the marker travels as an inherited custom property
        const stray = nodes[i].node.type.name === 'docProtected'
        const attrs: Record<string, string> = stray
          ? { 'data-stray-marker': '' }
          : { 'data-marker': text }
        if (stray) styles.push(`--li-marker:${cssString(text)}`)
        if (marker.picBulletSrc) {
          attrs['data-marker-pic'] = ''
          styles.push(`--li-marker-pic:url("${marker.picBulletSrc}")`)
        }
        // geometry fallback: when the paragraph has no w:ind of its own, use the numbering.xml level's indent;
        // marker font size comes from the level's rPr, else from the paragraph mark, else the
        // paragraph style (Word draws the number with the mark's run properties, never the first
        // text run's, whose size the paragraph strut inherits here)
        const def = refs[i].numId !== null ? storage.defs.get(refs[i].numId as string) : undefined
        const level = def?.levels[Math.max(0, refs[i].ilvl)]
        if (level) {
          const nodeAttrs = stray ? strayGeometryAttrs(nodes[i].node) : nodes[i].node.attrs
          const style = storage.styles?.get(String(nodeAttrs.styleId ?? ''))?.display
          // an explicit w:ind left (0 included) beats the numbering level's indent
          const leftTw =
            nodeAttrs.indentLeft != null
              ? Number(nodeAttrs.indentLeft)
              : (level.indentLeft ?? style?.indentLeftTwips ?? 0)
          if (nodeAttrs.indentLeft == null) {
            styles.push(`--li-left:${leftTw / 20}pt`)
          }
          const ownFirst =
            nodeAttrs.indentFirstLine == null ? null : Number(nodeAttrs.indentFirstLine)
          const firstTw = specialIndentTw(nodeAttrs, level) ?? style?.indentFirstLineTwips ?? 0
          const runSizeHalf =
            (stray
              ? (nodes[i].node.attrs.strayRuns as Run[] | null)?.[0]?.sizeHalfPoints
              : firstRunSizeHalfPoints(nodes[i].node)) ?? undefined
          const para = markerParagraphFont(nodeAttrs.styleId, storage)
          const markSizeHalf = stray
            ? runSizeHalf
            : ((nodes[i].node.attrs.markSize as number | null) ?? undefined)
          const szHalf = level.szHalfPoints ?? markSizeHalf ?? para.sizeHalf
          if (szHalf) styles.push(`--li-marker-size:${szHalf / 2}pt`)
          // a text-font glyph draws in its own face without letting that face's leading
          // stretch the line (an oversized w:sz below overrides the 0)
          if (marker.font) {
            styles.push(`--li-marker-font:"${cssFontName(marker.font)}"`, '--li-marker-lh:0')
          }
          // a level or mark w:sz above the text size grows the first line by the marker's own
          // natural height (Word); equal sizes keep the inherited line untouched
          if (szHalf && szHalf > (runSizeHalf ?? para.sizeHalf)) {
            styles.push(MARKER_NATURAL_LINE_HEIGHT)
          } else if (marker.symbolFont && effectiveLineRule(nodeAttrs, storage) !== 'exact') {
            // Word's line is the tallest ascent plus the tallest descent on it:
            // a Symbol bullet's ascent tops every Latin text face, so the box
            // (bottom-aligned, the glyph stays on the baseline) sets that height
            const textPt = (runSizeHalf ?? para.sizeHalf) / 2
            const linePt = symbolBulletLinePt(
              marker.symbolFont,
              (szHalf ?? para.sizeHalf) / 2,
              (stray ? null : firstRunFontAscii(nodes[i].node)) ?? para.family,
              textPt,
            )
            if (linePt) {
              styles.push(
                `--li-marker-lh:calc(${linePt}pt * var(--doc-line-mult,1))`,
                '--li-marker-va:bottom',
              )
            }
          }
          // the level's own run properties beat the mark's, and those the style's
          const mark = JSON.parse(
            String((!stray && nodes[i].node.attrs.markLook) || '{}'),
          ) as MarkerLook
          const bold = level.bold ?? mark.bold
          const italic = level.italic ?? mark.italic
          if (bold !== undefined) styles.push(`--li-marker-weight:${bold ? 700 : 400}`)
          if (italic !== undefined) styles.push(`--li-marker-slant:${italic ? 'italic' : 'normal'}`)
          const markerColor = hexColor(level.color ?? mark.color)
          if (markerColor) {
            styles.push(
              `--li-marker-color:#${markerColor}`,
              `--dk-li-mc:${darkPageColor(markerColor)}`,
            )
          }
          if (level.suff === 'space' || level.suff === 'nothing') attrs['data-suff'] = level.suff
          if (markerClippedByCell(doc, nodes[i].pos, nodeAttrs, level, szHalf ?? 20))
            attrs['data-marker-clip'] = ''

          // Word's default tab after the marker: a marker that escapes the hanging
          // area (or one with no hanging area at all) pushes first-line text to
          // the next tab stop, not right up against the marker
          const tabSuff = level.suff === undefined || level.suff === 'tab'
          let widthTw: number | null = null
          if (
            text &&
            firstTw != null &&
            (level.lvlJc !== undefined ||
              (tabSuff && (firstTw >= 0 || leftTw > 0 || storage.indentNotTabStop)))
          ) {
            // no level/run size -> the marker renders at the li's 1em; family
            // inherits from the li unless the level declares a text font
            widthTw = measureMarkerTwips(
              text,
              marker.font ?? para.family,
              (szHalf ?? para.sizeHalf) / 2,
              bold ?? para.bold,
            )
          }
          // lvlJc right/center: the marker's end/middle sits at the marker position,
          // so its box starts earlier by the glyph width (or half of it)
          const shift =
            widthTw === null || !level.lvlJc
              ? 0
              : level.lvlJc === 'right'
                ? widthTw
                : Math.round(widthTw / 2)
          if (firstTw != null && firstTw < 0 && (ownFirst == null || shift > 0)) {
            styles.push(`--li-hang:${(-firstTw + shift) / 20}pt`)
          }
          // no hanging area: the marker sits at the first-line position instead of
          // hanging the CSS default before it; its tab then runs to the next stop
          if (firstTw != null && firstTw >= 0) {
            styles.push(`--li-hang:${shift / 20}pt`)
            if (ownFirst == null && firstTw > 0) styles.push(`text-indent:${firstTw / 20}pt`)
          }
          if (tabSuff && widthTw !== null && firstTw != null) {
            const boxStart = leftTw + firstTw - shift
            // without a hanging area nothing can "fit": the tab always runs to a stop
            const hangStop = firstTw < 0 && !storage.indentNotTabStop
            const stops = paragraphTabStops(nodeAttrs, storage)
            if (level.tabStop !== undefined) stops.push(level.tabStop)
            const adv = markerTabAdvance(
              boxStart,
              widthTw,
              hangStop ? leftTw : boxStart,
              storage.defaultTabTwips ?? 720,
              stops,
            )
            if (adv !== null) styles.push(`--li-tab:${adv / 20}pt`)
          }
        }
        if (styles.length > 0) attrs.style = styles.join(';')
        decos.push(Decoration.node(nodes[i].pos, nodes[i].pos + nodes[i].node.nodeSize, attrs))
      })
      return DecorationSet.create(doc, decos)
    }

    interface CachedMarkers {
      defs: Map<string, NumberingDef>
      mode: string
      decos: DecorationSet | null
    }
    const viewKey = () =>
      `${revisionDisplayState.mode}${revisionDisplayState.balloons ? ' balloons' : ''}`
    const fresh = (doc: PmNode): CachedMarkers => ({
      defs: storage.defs,
      mode: viewKey(),
      decos: compute(doc),
    })
    const key = new PluginKey<CachedMarkers>('listNumbering')
    return [
      new Plugin<CachedMarkers>({
        key,
        state: {
          init: (_config, state) => fresh(state.doc),
          apply(tr, old) {
            // defs is replaced (never mutated) on open/reparse and marker overlay
            if (old.defs !== storage.defs || old.mode !== viewKey()) return fresh(tr.doc)
            if (!tr.docChanged) return old
            // markers depend on the sequence of list items: a local edit that
            // touches no list item (and adds/removes no block) cannot move one
            const touched = localEditBlocks(tr)
            if (touched && old.decos) {
              const mapped = old.decos.map(tr.mapping, tr.doc)
              // list items inside a touched table count too (a cell can hold a list)
              const isListNode = (n: PmNode) =>
                n.type.name === 'docListItem' ||
                (n.type.name === 'docProtected' && !!n.attrs.strayList)
              const hasList = (node: PmNode) => containsNode(node, isListNode)
              if (!touchedNeedsRecompute(tr, touched, mapped, hasList))
                return { ...old, decos: mapped }
            }
            return fresh(tr.doc)
          },
        },
        props: {
          decorations(state) {
            return key.getState(state)?.decos ?? null
          },
        },
      }),
    ]
  },
})
