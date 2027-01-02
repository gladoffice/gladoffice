// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { WORDART_PRESETS, wordArtStrokePx } from '@gladoffice/ui/wordart-presets'
import {
  autospaceBoundaries,
  autospacePadBetween,
  codePointLengthAt,
  cssAutoLineMult,
  cssCsFontFamily,
  hangulSpaceOffsets,
  cssRunFontFamily,
  cssLeadTop,
  cssLineHeight,
  cssExactLineCap,
  runsLineFactor,
  runLetterSpacingCss,
  fontKerningCss,
  strutFontCss,
  textHasComplexScript,
  WORD_AUTO_SPACING_PT,
  SPACE_ONLY_RE,
} from '../../line-metrics'
import {
  boxFillCss,
  custGeomBackgroundCss,
  connectorCss,
  isStraightLineKind,
  shadowCss,
  shapeBackgroundCss,
  shapeTextInsetsPx,
} from '../shape-svg'
import { pictureTransformFns, quarterTurnInsetPx, quarterTurnMarginCss } from '../image-rotation'
import { dkBackground, dkBorder, dkColor, type DkBorderSide } from '../dark-page'
import { hfCellGeometry, hfCellParaStyle, hfRowStyle, wordArtSvgParts } from '../hf-dom'
import { INLINE_RULE_CLASS, inlineRuleDecls } from '../inline-rule'
import { leftOutSplitter } from '../left-out'
import { safeLinkHref } from '../link-actions'
import { NOT_EXPORTED } from '../not-exported'
import { textColorDecls } from '../text-color'
import { revisionDisplayState, runAsOriginal } from '../revision-view'
import { textOutlineDecl } from '../text-outline'
import {
  doubleStrikeDecl,
  glowDecl,
  paperColorEffect,
  positionDecl,
  textEffectDecls,
} from '../text-effects'
import { emptyFieldLabel } from '@gladoffice/docx-engine'
import type {
  AutoSpace,
  Run,
  TextboxDisplay,
  TextboxParaDisplay,
  TextboxVert,
} from '@gladoffice/docx-engine'
import type { DomSpec } from '../extensions/block-attrs'
import { floatZIndex } from '../extensions/pictures'

/** Max explicit run size (half-points, plus uniformity) when every run declares one (blockAttrs' strut rule). */
export function runStrutHalfPoints(runs: Run[]): { halfPoints: number; uniform: boolean } | null {
  let max: number | null = null
  let min: number | null = null
  for (const run of runs) {
    if (SPACE_ONLY_RE.test(run.text)) continue
    if (run.sizeHalfPoints == null) return null
    max = Math.max(max ?? 0, run.sizeHalfPoints)
    min = Math.min(min ?? Infinity, run.sizeHalfPoints)
  }
  return max === null ? null : { halfPoints: max, uniform: max === min }
}

/** Run[] port of extensions' paraDeclaredFontFamily (strut face follows the runs). */
export function runsDeclaredFontFamily(runs: Run[]): string | null {
  let first: string | null = null
  for (const run of runs) {
    const ea = run.font || null
    const ascii = run.fontAscii || null
    if (!ea && !ascii) return null
    first ??= cssRunFontFamily(ascii, ea)
  }
  return first
}

/** rendering of an anchored textbox (code box / callout card); text is editable in place */
/**
 * WordArt preset CSS approximation applied to the entire textbox container.
 * color: used as -webkit-text-fill-color; stroke: optional -webkit-text-stroke.
 * Derived from the shared cross-app presets; the wordArt-N entries keep
 * sessions with blocks inserted by the old docs-only gallery rendering.
 */
const WORDART_CSS: Record<string, { color: string; stroke?: string; textShadow?: string }> = {
  'wordArt-1': { color: '#4472C4' },
  'wordArt-2': { color: '#7B2FBE', stroke: '1px #4472C4' },
  'wordArt-3': { color: 'transparent', stroke: '2px #4472C4' },
  'wordArt-4': { color: '#1F3864', textShadow: '2px 2px 4px rgba(0,0,0,0.5)' },
  'wordArt-5': { color: '#ED7D31', textShadow: '0 0 8px #ED7D31, 0 0 16px #ED7D31' },
  'wordArt-6': { color: '#C00000' },
}
for (const p of WORDART_PRESETS) {
  WORDART_CSS[p.id] = {
    color: p.fill,
    stroke: p.outline ? `${wordArtStrokePx(p.outline.widthEmu)}px ${p.outline.color}` : undefined,
  }
}

/**
 * A box with its own fill (solid or picture) is drawing content: its text
 * contrasts with that fill, not with the paper, so the dark page leaves every
 * color inside it authored (`.doc-textbox-filled` exclusion in styles.css).
 * Unfilled boxes sit directly on the paper and follow the page like body text.
 */
const textboxIsFilled = (box: TextboxDisplay): boolean => Boolean(box.fill || box.fillImageDataUrl)

/** a box with turned text is known by its class: a rule on its inline style would restyle every
 *  paragraph whenever the page writes a style of its own (docs-document-runtime.md, Long documents) */
const textboxClass = (box: TextboxDisplay): string =>
  `doc-textbox${textboxIsFilled(box) ? ' doc-textbox-filled' : ''}${box.vert ? ' doc-textbox-turned' : ''}`

/** draws a box that is on the page again as `box` says */
export function restyleTextbox(el: HTMLElement, box: TextboxDisplay): void {
  el.setAttribute('style', textboxBoxStyle(box))
  el.classList.remove('doc-textbox-filled', 'doc-textbox-turned')
  el.classList.add(...textboxClass(box).split(' '))
}

/** the box's authored X; a vertical line's band straddles its stroke */
export const textboxLeftPx = (box: TextboxDisplay): number =>
  (box.offsetXEmu ?? 0) / 9525 - (box.lineVert ? (box.widthPx ?? 0) / 2 : 0)

/** the left of a box in its cell, whose width is that of the boxes' strut; Word starts one
 *  wider than the cell at the cell's left */
export function cellLeftCss(box: TextboxDisplay): string {
  if (!box.cellAlign) return `${textboxLeftPx(box).toFixed(1)}px`
  const free = `100% - ${box.widthPx ?? 0}px`
  return `max(0px, calc(${box.cellAlign === 'center' ? `(${free})/2` : free}))`
}

const TEXT_FLOW: Record<TextboxVert, string> = {
  eaVert: 'writing-mode:vertical-rl',
  vert: 'writing-mode:vertical-rl;text-orientation:sideways',
  vert270: 'writing-mode:sideways-lr',
  mongolianVert: 'writing-mode:vertical-lr',
  wordArtVert: 'writing-mode:vertical-lr;text-orientation:upright',
  wordArtVertRtl: 'writing-mode:vertical-rl;text-orientation:upright',
}

export function textboxBoxStyle(box: TextboxDisplay, opts?: { inCell?: boolean }): string {
  const boxW = box.widthPx ?? 189
  const boxH = box.heightPx ?? 113
  // Word keeps shape text inside the preset's text rectangle (e.g. the
  // ellipse's inscribed rect); bodyPr insets apply within that rect
  const inset = box.prst ? shapeTextInsetsPx(box.prst, boxW, boxH) : null
  // Word turns the text of a shape flipped top to bottom half round and leaves that of one
  // flipped left to right as it is: a turn of the box, and a mirrored outline under its text
  const area = !box.picture && !box.connector && !isStraightLineKind(box.prst)
  const turned = area && !!box.flipV
  const mirror = area && !!box.flipH !== turned
  const geomInset = inset && mirror ? { ...inset, l: inset.r, r: inset.l } : inset
  const pad = (v: number, geom: number): number => Math.round((v + geom) * 100) / 100
  const insetTop = pad(box.insetTopPx ?? 4.8, geomInset?.t ?? 0)
  const insetRight = pad(box.insetRightPx ?? 9.6, geomInset?.r ?? 0)
  const insetBottom = pad(box.insetBottomPx ?? 4.8, geomInset?.b ?? 0)
  const insetLeft = pad(box.insetLeftPx ?? 9.6, geomInset?.l ?? 0)
  // preset/custom geometry renders as an SVG background so the border follows
  // the outline (a clip-path would clip a CSS outline away with the box corners)
  const line = {
    diag: box.lineDiag,
    vert: box.lineVert,
    flipH: box.flipH,
    flipV: box.flipV,
    ...(box.borderWidthPx ? { widthPx: box.borderWidthPx } : {}),
    ...(box.lineDash ? { dash: box.lineDash } : {}),
    openArrow: box.openArrow,
    mirror,
    fillAlpha: box.fillAlpha,
    gradient: box.gradient,
  }
  const geomCss = box.pathData
    ? custGeomBackgroundCss(box.pathData, boxW, boxH, box.fill, box.borderColor, line)
    : box.connector
      ? connectorCss(box.connector, boxW, boxH, box.borderColor ?? '000000', line)
      : box.prst
        ? shapeBackgroundCss(box.prst, boxW, boxH, box.fill, box.borderColor, line, box.adjust)
        : null
  const waStyle = box.wordArtId ? WORDART_CSS[box.wordArtId] : undefined
  // picture fill (photo boxes / a:blipFill): tiles repeat at natural size,
  // stretch fills cover the whole box. Document data, hence inline.
  const fillImage = box.fillImageDataUrl
    ? `background-image:url("${box.fillImageDataUrl}");` +
      (box.fillTile
        ? 'background-repeat:repeat'
        : 'background-repeat:no-repeat;background-size:100% 100%')
    : ''
  const turn = ((box.rotDeg ?? 0) + (turned ? 180 : 0)) % 360
  // printing makes a picture of a filtered box, its text too: only an outline of its own needs that
  const shadow =
    box.shadow &&
    (box.fill || box.borderColor) &&
    shadowCss(box.shadow, turn, geomCss ? 'drop-shadow' : 'box-shadow')
  const transforms = pictureTransformFns(turn, box.picture && box.flipH, box.picture && box.flipV)
  // Word keeps floating drawing objects on the page: a column-relative X that
  // would hang past a paper edge is pulled back on (Word-authored files carry
  // far-negative posOffsets; drawn literally the box leaves the page and cuts
  // across the body text). The floor is the page left edge (a
  // float may sit in the margin), the cap the page right edge; a box wider
  // than the page pins at the left edge like Word. Page-frame offsets
  // (pagePinned / pageRelX) already measure from the page and stay raw, and
  // the authored offset is never rewritten — the clamp is display-only.
  // Cell-anchored boxes resolve against the zero-width .doc-cell-boxes strut
  // (100% = 0px collapses the cap below the floor, pinning every in-cell
  // float at the page edge) and position from the cell anyway: no clamp.
  const rawLeftPx = textboxLeftPx(box).toFixed(1)
  const leftCss = opts?.inCell
    ? cellLeftCss(box)
    : box.widthPx && !box.pagePinned && !box.pageRelX
      ? `clamp(calc(0px - var(--doc-margin-left,0px)), ${rawLeftPx}px, ` +
        `calc(var(--doc-content-w,100%) - ${box.widthPx}px + var(--doc-margin-right,0px)))`
      : `${rawLeftPx}px`
  const floatPos = box.floating
    ? `position:absolute;left:${leftCss};top:${((box.offsetYEmu ?? 0) / 9525).toFixed(1)}px`
    : ''
  return [
    geomCss ?? '',
    geomCss ? '' : boxFillCss(box, boxW, boxH),
    shadow ? `${geomCss ? 'filter' : 'box-shadow'}:${shadow}` : '',
    !geomCss && box.borderColor ? `border-color:#${box.borderColor}` : '',
    !geomCss && box.borderColor ? `border-width:${box.borderWidthPx ?? 1}px` : '',
    !geomCss && box.borderColor && box.borderDash ? `border-style:${box.borderDash}` : '',
    fillImage,
    // shape-style fontRef color: the box default, so runs carrying their own
    // w:color still override it through the run spans (+ dark-page twin)
    box.textColor ? `color:#${box.textColor};${dkColor(box.textColor)}` : '',
    floatPos,
    box.widthPx ? `width:${box.widthPx}px` : '',
    // Word clips fixed-height (noAutofit) boxes instead of growing them
    box.heightPx ? `height:${box.heightPx}px` : '',
    box.vert ? TEXT_FLOW[box.vert] : '',
    // turned lines need a length to break at
    box.vert && !box.heightPx && box.minHeightPx ? `height:${box.minHeightPx}px` : '',
    `padding:${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px`,
    transforms.length > 0 ? `transform:${transforms.join(' ')}` : '',
    waStyle?.color ? `-webkit-text-fill-color:${waStyle.color}` : '',
    waStyle?.stroke ? `-webkit-text-stroke:${waStyle.stroke}` : '',
    // imported VML WordArt outline (document data, not chrome)
    !waStyle?.stroke && box.textOutline
      ? `-webkit-text-stroke:${box.textOutline.widthPx}px #${box.textOutline.colorHex}`
      : '',
    // behindDoc anchor: under the body text (per box, so paragraphs mixing
    // behind and front drawings keep the split); the relativeHeight rank
    // orders overlapping floats within each band like the image z bands
    box.behind
      ? `z-index:${floatZIndex('behind', box.z ?? 0)}`
      : box.floating
        ? `z-index:${floatZIndex('front', box.z ?? 0)}`
        : '',
    // WordArt strings never wrap; spill instead of clipping when the
    // font-size approximation runs slightly wide
    box.nowrap ? 'white-space:nowrap;overflow:visible' : '',
    // wps:bodyPr anchor="ctr|b": text body hugs the box middle/bottom
    box.vAlign && box.heightPx
      ? `display:flex;flex-direction:column;justify-content:${
          box.vAlign === 'bottom' ? 'flex-end' : 'center'
        }`
      : '',
    waStyle?.textShadow ? `text-shadow:${waStyle.textShadow}` : '',
  ]
    .filter(Boolean)
    .join(';')
}

const AUTOSPACE_PAD_ATTRS = { class: 'doc-autospace-pad' }
const HANGUL_SPACE_ATTRS = { class: 'doc-hangul-space' }

/** texts directly before/after a run inside its paragraph (empty = none) */
export type RunNeighbours = { prev?: string; next?: string }

/**
 * static-DOM counterpart of the editor's autospace pad and hangul-space
 * decorations: the character after each CJK-Latin boundary (and the first one
 * when leadPad) carries the pad margin; a space with a hangul neighbour gets
 * the half-width space face
 */
export function padSegments(
  text: string,
  pads: boolean,
  leadPad: boolean,
  neighbours: RunNeighbours,
): unknown[] {
  const wraps: Array<[number, number, object]> = []
  if (pads) {
    const cuts = autospaceBoundaries(text)
    if (leadPad && text) cuts.unshift(0)
    for (const cut of cuts) {
      wraps.push([cut, cut + codePointLengthAt(text, cut), AUTOSPACE_PAD_ATTRS])
    }
  }
  for (const i of hangulSpaceOffsets(text, neighbours.prev, neighbours.next)) {
    wraps.push([i, i + 1, HANGUL_SPACE_ATTRS])
  }
  if (wraps.length === 0) return [text]
  wraps.sort((a, b) => a[0] - b[0])
  const out: unknown[] = []
  let start = 0
  for (const [from, end, attrs] of wraps) {
    if (from > start) out.push(text.slice(start, from))
    out.push(['span', attrs, text.slice(from, end)])
    start = end
  }
  if (start < text.length) out.push(text.slice(start))
  return out
}

/** Text an export leaves out: in view, what was deleted or moved away struck through. */
const leftOutSpec = (hidden: boolean, content: unknown[]): DomSpec => {
  const style = hidden ? '' : 'text-decoration:line-through'
  return ['span', { class: 'doc-left-out', style, ...NOT_EXPORTED }, ...content]
}

/** Draws a kept block's texts in their order, given what an export leaves out of them. */
export function textSpecs(pieces: unknown) {
  const split = leftOutSplitter(pieces)
  return (value = '', text = true): unknown[] =>
    split(value, text).map((p) => {
      if (p.before === undefined) return p.text
      return p.note ? ['span', noteMarkAttrs(p.note)] : leftOutSpec(p.hidden, [p.text])
    })
}

/** Tells an HTML export the note of a mark in a kept block (html-export.ts). */
const noteMarkAttrs = (note: { kind: string; id: string }) => ({
  'data-note-ref': note.id,
  'data-note-kind': note.kind,
})

/** run → styled <span> (+ inline <img>) specs, shared by textbox and table-cell rendering */
export function runSpanSpecs(
  run: Run,
  autoSpace?: AutoSpace,
  leadPad = false,
  neighbours: RunNeighbours = {},
): DomSpec[] {
  const out: DomSpec[] = []
  // a run can carry both w:t text and a w:drawing; the text renders before the
  // image (generate.ts / the editable path keep the same order)
  if (run.text !== '' || !run.image) out.push(textSpanSpec(run, autoSpace, leadPad, neighbours))
  if (run.image?.rule) {
    const decls = inlineRuleDecls({ ...run.image.rule, sizeHalfPoints: run.sizeHalfPoints })
    out.push([
      'span',
      { class: INLINE_RULE_CLASS, ...(decls.length ? { style: decls.join(';') } : {}) },
    ])
  } else if (run.image?.dataUrl) {
    // (an image run without a picture is a drawing the model carries unseen)
    const attrs: Record<string, string> = { class: 'doc-inline-img', src: run.image.dataUrl }
    const { widthPx, heightPx, rotDeg, flipH, flipV } = run.image
    const styles: string[] = []
    if (widthPx)
      styles.push(`width:${widthPx}px`, heightPx ? `height:${heightPx}px` : 'height:auto')
    const xf = pictureTransformFns(rotDeg, flipH, flipV)
    if (xf.length) styles.push(`transform:${xf.join(' ')}`)
    const qtMargin = quarterTurnMarginCss(quarterTurnInsetPx(widthPx ?? 0, heightPx ?? 0, rotDeg))
    if (qtMargin) styles.push(qtMargin)
    if (styles.length) attrs.style = styles.join(';')
    out.push(['img', attrs])
  }
  // hidden or shown with the view, as the marks of the text are (styles.css, .rev-display-*)
  const drawn: DomSpec[] = run.del
    ? [['span', { class: 'doc-left-out doc-del', ...NOT_EXPORTED }, ...out]]
    : run.vanish || run.noteRef?.hidden
      ? [leftOutSpec(true, out)]
      : out
  return run.ins ? [['span', { class: 'doc-ins' }, ...drawn]] : drawn
}

export function textSpanSpec(
  run: Run,
  autoSpace?: AutoSpace,
  leadPad = false,
  neighbours: RunNeighbours = {},
): DomSpec {
  // the protected node view redraws when the view changes (protected-node.ts)
  if (revisionDisplayState.mode === 'original') run = runAsOriginal(run)
  const cs = run.csFont && textHasComplexScript(run.text) ? run.csFont : undefined
  const letterSpacing = runLetterSpacingCss(run)
  const kerning = fontKerningCss(run)
  const runStyle = [
    // authored color stays the declaration; the --dk-c twin feeds the dark page (dark-page.ts)
    run.color && !paperColorEffect(run.textEffect) ? textColorDecls(run.color).join(';') : '',
    run.bold ? 'font-weight:700' : run.bold === false ? 'font-weight:normal' : '',
    run.italic ? 'font-style:italic' : run.italic === false ? 'font-style:normal' : '',
    run.underline ? 'text-decoration:underline' : '',
    run.font || run.fontAscii || cs
      ? `font-family:${
          cs
            ? cssCsFontFamily(cs, run.fontAscii, run.font)
            : cssRunFontFamily(run.fontAscii, run.font)
        }`
      : '',
    run.sizeHalfPoints ? `font-size:${run.sizeHalfPoints / 2}pt` : '',
    letterSpacing ? `letter-spacing:${letterSpacing}` : '',
    kerning ? `font-kerning:${kerning}` : '',
    run.textOutline ? textOutlineDecl(run.textOutline) : '',
    run.textEffect ? textEffectDecls(run.textEffect).join(';') : '',
    run.dstrike ? doubleStrikeDecl() : '',
    run.glow ? glowDecl(run.glow) : '',
    run.positionHalfPoints ? positionDecl(run.positionHalfPoints) : '',
    run.caps === 'all' ? 'text-transform:uppercase' : '',
    run.caps === 'small' ? 'font-variant-caps:small-caps' : '',
    run.caps === 'none' ? 'text-transform:none;font-variant-caps:normal' : '',
    // explicit autoSpaceDE/DN off also disables the browser's native gap (same as the editor path)
    autoSpace === false ? 'text-autospace:no-autospace' : '',
  ]
    .filter(Boolean)
    .join(';')
  const text = padSegments(run.text, autoSpace !== false, leadPad, neighbours)
  const content = run.ruby ? [['ruby', { class: 'doc-ruby' }, ...text, ['rt', run.ruby.rt]]] : text
  // hyperlink runs keep the editable path's look (.doc-link) and, for an allowed
  // target only, a real href; App-level click handling prevents in-place
  // navigation (jump on mod+click). A refused target stays a link without href.
  const attrs: Record<string, string> = run.noteRef ? noteMarkAttrs(run.noteRef) : {}
  if (runStyle) attrs.style = runStyle
  if (run.styleId) attrs['data-style'] = run.styleId
  const label = emptyFieldLabel(run)
  if (label) attrs['data-field-label'] = label
  if (run.link?.href) {
    attrs.class = run.link.plain ? 'doc-link doc-link-plain' : 'doc-link'
    const href = safeLinkHref(run.link.href)
    if (href) attrs.href = href
    if (run.link.tooltip) attrs.title = run.link.tooltip
    return ['a', attrs, ...content]
  }
  return ['span', attrs, ...content]
}

/** text directly touching run k on one side; a picture (drawn after its run's
 *  text) breaks adjacency like the editor's non-text inlines, empty runs are skipped */
function adjacentRunText(runs: Run[], k: number, step: 1 | -1): string {
  if (step > 0 && runs[k].image) return ''
  for (let j = k + step; j >= 0 && j < runs.length; j += step) {
    const r = runs[j]
    if (step < 0 && r.image) return ''
    if (r.text !== '') return r.text
    if (r.image) return ''
  }
  return ''
}

/** run spans with pads at run-boundary CJK-Latin seams (empty runs keep their span, no pad) */
export function runSpansWithPads(runs: Run[], autoSpace?: AutoSpace): DomSpec[] {
  const out: DomSpec[] = []
  let prevText = ''
  runs.forEach((run, k) => {
    let leadPad = false
    const neighbours: RunNeighbours = {
      prev: adjacentRunText(runs, k, -1),
      next: adjacentRunText(runs, k, 1),
    }
    if (run.text !== '') {
      leadPad = autoSpace !== false && autospacePadBetween(prevText, run.text)
      prevText = run.text
    }
    out.push(...runSpanSpecs(run, autoSpace, leadPad, neighbours))
  })
  return out
}

/** camelCase style record (hf-dom helpers) as inline CSS text */
function styleText(style: Record<string, string>): string {
  return Object.entries(style)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`)
    .join(';')
}

/** table row inside a textbox: the header/footer layout-table row markup
 *  (flex columns sized by the cells, per-cell borders / shading / margins) */
function textboxRowSpec(para: TextboxParaDisplay): DomSpec {
  const cells = (para.cells ?? []).map((cell): DomSpec => {
    const geom = hfCellGeometry(cell)
    const decls = [styleText(geom.style)]
    // document content colors (w:shd / borders) plus their dark-page twins
    if (cell.fill) decls.push(`background-color:#${cell.fill}`, dkBackground(`#${cell.fill}`))
    for (const [side, css] of Object.entries(geom.borders)) {
      decls.push(dkBorder(side as DkBorderSide, css))
    }
    const lines = (cell.paras.length > 0 ? cell.paras : [[]]).map((runs, k): DomSpec => {
      const attrs: Record<string, string> = { class: 'page-hf-cell-para' }
      const style = styleText(hfCellParaStyle(cell.paraProps?.[k]))
      if (style) attrs.style = style
      return runs.length === 0 ? ['div', attrs, ' '] : ['div', attrs, ...runSpansWithPads(runs)]
    })
    return ['div', { class: 'page-hf-cell', style: decls.filter(Boolean).join(';') }, ...lines]
  })
  const attrs: Record<string, string> = { class: 'doc-textbox-row page-hf-row' }
  const style = styleText(hfRowStyle(para.row))
  if (style) attrs.style = style
  return ['div', attrs, ...cells]
}

export function renderTextboxSpec(box: TextboxDisplay, opts?: { inCell?: boolean }): DomSpec {
  const style = textboxBoxStyle(box, opts)
  const boxAttrs: Record<string, string> = {
    class: textboxClass(box),
  }
  if (style) boxAttrs.style = style
  // page-absolute V rendered from the anchor: syncFloatShifts re-pins it
  if (box.floating && box.pageRelV) {
    boxAttrs['data-page-rel-v'] = '1'
    if (box.pageRelVFrom === 'page') boxAttrs['data-page-rel-from'] = 'page'
  }
  // page-absolute X: the column-layout counter-translate keys on this
  if (box.floating && box.pageRelX) boxAttrs['data-page-rel-x'] = '1'
  // wrapNone/front/behind boxes never open pages: Word clips them at their
  // anchor's page edge (a letterhead's page-tall art box must not add a page)
  if (box.floating && !box.bandTopPx && !box.bandBottomPx && !box.wrapSide) {
    boxAttrs['data-no-spill'] = '1'
  }

  // floating WordArt (a body watermark): the string stretched to the box, as
  // the header watermark draws it; the paragraphs stay for search and save
  const wa = box.wordArt
  const waParts = wa ? wordArtSvgParts(wa, box.widthPx ?? 0, box.heightPx ?? 0) : null
  if (wa && waParts) {
    const SVG_NS = 'http://www.w3.org/2000/svg'
    return [
      'div',
      boxAttrs,
      [
        `${SVG_NS} svg`,
        { ...waParts.svg, 'aria-hidden': 'true' },
        [`${SVG_NS} text`, waParts.text, wa.text],
      ],
    ]
  }

  const paras: DomSpec[] = box.paras.map((para) => {
    if (para.cells) return textboxRowSpec(para)
    const spans: DomSpec[] = runSpansWithPads(para.runs, para.autoSpace)
    const text = para.runs.map((r) => r.text).join('')
    // same line strut as body/cell paragraphs (factor by run fonts + run-size
    // strut + grid snapping); inheriting the page's computed line-height
    // instead inflated every CJK textbox line to the body's pixel value
    const fontStyles: string[] = []
    if (text && !SPACE_ONLY_RE.test(text)) {
      fontStyles.push(`--doc-line-factor:${runsLineFactor(para.runs, text)}`)
      const fam = runsDeclaredFontFamily(para.runs)
      if (fam) fontStyles.push(`font-family:${fam}`)
      const strut = runStrutHalfPoints(para.runs)
      if (strut) fontStyles.push(...strutFontCss(strut))
    } else {
      // space-only paragraph: the mark sizes the line (Word probe 2026-09-11),
      // with the Latin factor like body/cell empties, never the space run
      fontStyles.push('--doc-line-factor:var(--doc-line-factor-latin,1.2)')
      if (para.emptyRunSizeHalfPoints)
        fontStyles.push(`font-size:${para.emptyRunSizeHalfPoints / 2}pt`)
    }
    const lineMult = cssAutoLineMult(para.lineRule, para.lineRawTwips, para.lineSpacing)
    const lh = cssLineHeight(para.lineRule, para.lineRawTwips, para.lineSpacing)
    const lhCap = cssExactLineCap(para.lineRule, para.lineRawTwips)
    const leadTop = cssLeadTop(para.lineRule, para.lineRawTwips, para.lineSpacing)
    const pStyles = [
      para.align ? `text-align:${para.align}` : '',
      // .doc-textbox-para's pre-wrap would still wrap a nowrap (WordArt) box
      box.nowrap ? 'white-space:nowrap' : '',
      ...fontStyles,
      // undeclared spacing inherits the document default via the
      // .doc-textbox-para stylesheet rule (an inline base would override it)
      lh ? `line-height:${lh}` : '',
      lhCap ? `--doc-lh-cap:${lhCap}` : '',
      // explicit single (mult 1) still overrides an inherited style/doc multiple
      lineMult ? `--doc-line-mult:${lineMult}` : '',
      leadTop ? `--doc-lead-top:${leadTop}` : '',
      // w:snapToGrid=0 opts the paragraph out of docGrid snapping (Word applies
      // the typed line grid inside textboxes too)
      para.snapToGrid === false ? '--doc-grid-pitch:0.0001px' : '',
      para.indentLeft != null ? `margin-inline-start:${para.indentLeft / 20}pt` : '',
      para.indentRight != null ? `margin-inline-end:${para.indentRight / 20}pt` : '',
      para.indentFirstLine != null ? `text-indent:${para.indentFirstLine / 20}pt` : '',
      // != null: an explicit 0 twips must still emit (matches the sub-editor)
      para.spaceBeforeAuto
        ? `margin-top:${WORD_AUTO_SPACING_PT}pt`
        : para.spaceBefore != null
          ? `margin-top:${para.spaceBefore / 20}pt`
          : '',
      para.spaceAfterAuto
        ? `margin-bottom:${WORD_AUTO_SPACING_PT}pt`
        : para.spaceAfter != null
          ? `margin-bottom:${para.spaceAfter / 20}pt`
          : '',
    ]
      .filter(Boolean)
      .join(';')
    const fixedLh = (para.lineRule === 'exact' && para.lineRawTwips) || para.lineRule === 'atLeast'
    const pAttrs: Record<string, string> = {
      class: `doc-textbox-para${spans.length === 0 ? ' doc-textbox-para-empty' : ''}${
        fixedLh ? ' doc-lh-fixed' : ''
      }${para.snapToGrid === false ? ' doc-nosnap' : ''}`,
    }
    if (para.styleId) pAttrs['data-style'] = para.styleId
    if (para.bidi ?? para.bidiInherited) pAttrs.dir = 'rtl'
    if (pStyles) pAttrs.style = pStyles
    // empty paragraphs hold a <br> so the caret can land on them while editing
    return spans.length > 0 ? ['div', pAttrs, ...spans] : ['div', pAttrs, ['br', {}]]
  })

  return ['div', boxAttrs, ...paras]
}
