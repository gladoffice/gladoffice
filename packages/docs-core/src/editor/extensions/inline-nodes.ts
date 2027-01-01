// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { fromBase64, parseDataUrl } from '@gladoffice/platform/base64'
import { newRunPictureXml } from '../run-picture'
import { imageSizeFromBytes } from '@gladoffice/pptx-render/image-dpi'
import { AutoDirectionExtension } from '../direction'
import { PressSelectionSync } from '../press-selection'
import { Node } from '@tiptap/core'
import { UndoRedo } from '@tiptap/extensions'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Decoration } from '@tiptap/pm/view'
import {
  cssAutoLineMult,
  cssLeadTop,
  cssLineHeight,
  cssExactLineCap,
  strutFontCss,
  WORD_AUTO_SPACING_PT,
} from '../../line-metrics'
import { textAlignDecl } from '../text-effects'
import { withHtmlInertAttributes } from '../html-inert'
import { hexColor } from '../text-color'
import { noteMarkText } from '../../note-format'
import { t } from '../../i18n/locale'
import {
  displayMathAlign,
  emptyFieldLabel,
  drawingAltOf,
  drawingCrop,
  type EqLayout,
  type ImageEffects,
  type TextboxListMarker,
} from '@gladoffice/docx-engine'
import { KEPT_ATTR, keptRun } from '../convert/run-kept'
import {
  INLINE_RULE_CLASS,
  inlineRuleDecls,
  parseInlineRuleEl,
  type InlineRule,
} from '../inline-rule'
import { dkBackground } from '../dark-page'
import { fillInk } from '../shading-ink'
import { inlineMathLatex, inlineMathML } from '../equation'
import { heldMarker, heldMath } from '../math-clipboard'
import { NOT_EXPORTED } from '../not-exported'
import {
  BoldMark,
  BookmarkMark,
  CommentMark,
  InsMark,
  DelMark,
  CtrlCheckboxMark,
  InlineSdtMark,
  DocPtabMark,
  InstrFieldMark,
  SymMark,
  ItalicMark,
  LinkMark,
  RefFieldMark,
  RevisionOriginalExtension,
  RprChangeMark,
  StrikeMark,
  TextStyleMark,
  UnderlineMark,
} from '../marks'
import { FormatOffClearExtension } from '../format-off-clear'
import { TabStopExtension } from '../decoration-extensions'
import { InactiveSelectionExtension } from '../inactive-selection'
import { CheckboxToggleExtension } from '../checkbox-toggle'
import { pictureTransformFns, quarterTurnInsetPx } from '../image-rotation'
import {
  isSpaceOnlyParagraph,
  explicitStrutHalfPoints,
  paraDeclaredFontFamily,
  paraLineFactor,
} from './block-attrs'
import { MARKER_NATURAL_LINE_HEIGHT, substituteMarkerStyles } from './list-numbering'
import { persistableImage, EMU_PER_PX, floatZIndex, pictureFilterCss } from './pictures'
import {
  BAND_SHIFT_CSS,
  PAGE_BAND_FLOAT_CSS,
  pictureX,
  wrapSliverGuardCss,
} from './protected-box-spec'

/**
 * Undo and Redo with Ctrl+Shift+Z always a redo. When a keydown's key stays lowercase with Shift
 * held (Caps Lock on, some layouts, Playwright), ProseMirror's keymap falls back to the unshifted
 * Ctrl+Z binding once redo fails, so with nothing to redo the key undid the last edit.
 */
export const DocsUndoRedo = UndoRedo.extend({
  addKeyboardShortcuts() {
    const redo = () => {
      this.editor.commands.redo()
      return true
    }
    return { ...this.parent?.(), 'Shift-Mod-z': redo, 'Shift-Mod-я': redo }
  },
})

export const DocDocument = Node.create({
  name: 'doc',
  topNode: true,
  content: 'block+',
})

export const DocText = Node.create({
  name: 'text',
  group: 'inline',
})

/** Footnote / endnote reference marker: an atomic superscript number. */
export const DocNoteRef = Node.create({
  name: 'docNoteRef',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      kind: { default: 'footnote' as 'footnote' | 'endnote' },
      id: { default: '' },
      num: { default: 1 },
      /** the marker as read when it is not a number (a reference to a note the file lacks) */
      label: { default: null as string | null },
      /** the text of a custom mark, as read (never from pasted HTML); it takes no number */
      mark: { default: null as string | null, parseHTML: () => null },
      kept: KEPT_ATTR,
      hidden: { default: null as true | null, parseHTML: () => null },
    }
  },
  parseHTML() {
    return [{ tag: 'sup[data-note-ref]' }]
  },
  renderHTML({ node }) {
    return [
      'sup',
      {
        'data-note-ref': String(node.attrs.id),
        'data-note-kind': String(node.attrs.kind),
        class: `doc-note-ref${node.attrs.hidden ? ' doc-left-out' : ''}`,
        title: node.attrs.kind === 'footnote' ? t('editorFootnote') : t('editorEndnote'),
      },
      // bare superscript number, matching Word; hover/selection accents live in CSS
      node.attrs.mark !== null
        ? String(node.attrs.label ?? '')
        : noteMarkText(node.attrs.kind as 'footnote' | 'endnote', Number(node.attrs.num) || 1),
    ]
  },
})

/** Index entry (XE field) marker: invisible in Word, a small chip on screen. */
export const DocXeMark = Node.create({
  name: 'docXeMark',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      term: { default: '' },
      switches: { default: null as string | null, parseHTML: () => null },
      kept: { ...KEPT_ATTR, parseHTML: heldMarker },
      clip: { default: null as string | null, parseHTML: () => null },
    }
  },
  parseHTML() {
    return [
      { tag: 'span[data-xe-term]' },
      { tag: 'span[data-marker-clip]', getAttrs: (el) => (heldMarker(el) ? null : false) },
    ]
  },
  renderHTML({ node }) {
    // another invisible field or a range's end in an index entry's place
    if (!node.attrs.term) {
      const run = keptRun(node.attrs)
      const label = emptyFieldLabel(run)
      const clip = node.attrs.clip ? { 'data-marker-clip': String(node.attrs.clip) } : {}
      return label
        ? [
            'span',
            { 'data-field-label': label, class: 'doc-ref-field', title: run.instrField, ...clip },
          ]
        : ['span', { class: 'doc-kept-mark', ...clip }]
    }
    return [
      'span',
      {
        'data-xe-term': String(node.attrs.term),
        class: 'doc-xe-mark',
        ...NOT_EXPORTED,
        title: t('editorIndexEntry', { term: String(node.attrs.term) }),
      },
    ]
  },
})

/**
 * Phonetic guide (w:ruby): atomic, renders as a native <ruby> element.
 * `xml` is the exact <w:ruby> fragment that saves verbatim.
 */
export const DocRuby = Node.create({
  name: 'docRuby',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      base: { default: '' },
      rt: { default: '' },
      xml: { default: '' },
    }
  },
  parseHTML() {
    return [{ tag: 'ruby[data-doc-ruby]' }]
  },
  renderText({ node }) {
    return String(node.attrs.base ?? '')
  },
  renderHTML({ node }) {
    return [
      'ruby',
      { 'data-doc-ruby': 'true', class: 'doc-ruby' },
      String(node.attrs.base),
      ['rt', {}, String(node.attrs.rt)],
    ]
  },
})

/** The shapes are drawn: a Latin font's circle or square is far smaller than the one Word uses. */
const ENCLOSURES: Record<string, string> = {
  '\u25cb': 'circle',
  '\u25a1': 'square',
  '\u25b3': 'triangle',
  '\u25c7': 'diamond',
}

/**
 * Enclosed or combined characters (an EQ field of the file), shown overlaid, and a MathType
 * equation number, shown as its cached label: saved as read.
 */
export const DocEqLayout = Node.create({
  name: 'docEqLayout',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return { base: { default: '' }, layout: KEPT_ATTR, kept: KEPT_ATTR }
  },
  renderText({ node }) {
    return String(node.attrs.base ?? '')
  },
  renderHTML({ node }) {
    const layout = node.attrs.layout as EqLayout | null
    if (!layout)
      return node.attrs.kept
        ? ['span', String(node.attrs.base)]
        : ['span', { class: 'doc-kept-mark' }]
    const { kind, a, b, style } = layout
    if (kind === 'combine') return ['span', { class: 'doc-combine' }, ['span', a], ['span', b]]
    if (kind === 'ruby') return ['ruby', { class: 'doc-ruby' }, b, ['rt', a]]
    const look = `${style === 'enlarge' ? ' enlarge' : ''}${[...b].length > 1 ? ' two' : ''}`
    return [
      'span',
      { class: `doc-enclose${look}` },
      ['span', { class: `doc-enclosure ${ENCLOSURES[a] ?? ''}` }, a],
      ['span', { class: 'doc-enclosed' }, b],
    ]
  },
})

/**
 * Inline picture in a table cell (document content: sizes stay in px, no theme
 * tokens). `xml` is the exact <w:drawing> fragment that saves verbatim.
 */
export const DocInlineImage = Node.create({
  name: 'docInlineImage',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      imageHref: { default: null },
      dataUrl: { default: '' },
      widthPx: { default: null as number | null },
      heightPx: { default: null as number | null },
      xml: { default: '' },
      /** floating (wp:anchor) picture: wrap kind + anchor offsets (display only) */
      wrap: { default: null as string | null },
      offsetXEmu: { default: null as number | null },
      offsetYEmu: { default: null as number | null },
      relV: { default: null as string | null },
      relH: { default: null as string | null },
      /** margin-aligned place (the Position gallery's): left/center/right, top/center/bottom */
      posH: { default: null as string | null },
      posV: { default: null as string | null },
      wrapDistTopEmu: { default: null as number | null },
      wrapDistBottomEmu: { default: null as number | null },
      wrapDistLeftEmu: { default: null as number | null },
      wrapDistRightEmu: { default: null as number | null },
      /** picture outline (pic:spPr a:ln solid fill, display-only) */
      border: { default: null as { color: string; widthPt: number } | null },
      /** recolor and shadow (display only) */
      effects: { default: null as ImageEffects | null, rendered: false },
      /** positionV line/center: the picture centers on its anchor line (display only) */
      lineCenterV: { default: false },
      /** pic a:xfrm rot (deg clockwise) / mirror flips (display only; the xml saves verbatim) */
      rotDeg: { default: null as number | null },
      flipH: { default: false },
      flipV: { default: false },
      /** stacking rank, in the picture blocks' rank space (run-picture.ts) */
      z: { default: null as number | null },
      /** true: z was re-ranked from a producer's own relativeHeight, which xml still holds;
       *  false: an arrange wrote base + z into xml, so saving re-encodes any re-ranked anchor */
      zNormalized: { default: null as boolean | null, rendered: false },
      /** the new bytes of a replaced picture: on save its drawing points at them (run-picture.ts) */
      replace: { default: null as { base64: string; mime: string } | null, rendered: false },
      /** the run's raw <w:rPr> slice, re-emitted before the fragment on save (not rendered) */
      rawRPr: { default: null as string | null, rendered: false },
      /** VML horizontal rule (alone or sharing the paragraph): {colorHex?, thicknessPx?, sizeHalfPoints?, widthPx?, align?}; drawn as a rule on its own line */
      rule: { default: null as InlineRule | null },
      /** the rule opens a paragraph that goes on with content: compact rule line (Word) */
      leadRule: { default: false },
    }
  },
  parseHTML() {
    return [
      {
        // our own copy renders the picture as src; only a data: (or open-document)
        // image is kept, never a remote URL the page would fetch
        tag: 'img[data-inline-image]',
        getAttrs: (el) => {
          const img = el as HTMLImageElement
          const src = img.getAttribute('src') ?? ''
          if (!persistableImage(src)) return false
          let natural: { w: number; h: number } | undefined
          const data = parseDataUrl(src)
          if (data) {
            try {
              const bytes = fromBase64(data.data)
              natural = imageSizeFromBytes(bytes)
              if (!natural && data.type === 'image/gif' && bytes.length >= 10) {
                natural = { w: bytes[6] | (bytes[7] << 8), h: bytes[8] | (bytes[9] << 8) }
              }
            } catch {
              return false
            }
          }
          const px = (style: string) =>
            /^\d+(?:\.\d+)?px$/.test(style) ? Number.parseFloat(style) : 0
          const widthPx = img.width || px(img.style.width) || natural?.w || null
          const heightPx = img.height || px(img.style.height) || natural?.h || null
          const attrs = { dataUrl: src, widthPx, heightPx }
          if (!data || !widthPx || !heightPx) return attrs
          return {
            ...attrs,
            xml: newRunPictureXml({ widthPx, heightPx, altText: img.alt }),
            replace: { base64: data.data, mime: data.type },
          }
        },
      },
      { tag: 'span[data-inline-rule]', getAttrs: (el) => parseInlineRuleEl(el as HTMLElement) },
    ]
  },
  renderHTML({ node }) {
    const rule = node.attrs.rule as InlineRule | null
    // no picture and no rule: a drawing the editor carries unseen (a text-less shape,
    // a chart) so that saving writes it back; it takes no room, as before
    if (!rule && !node.attrs.dataUrl) return ['span', { 'data-unseen-drawing': '1' }]
    if (rule) {
      const ruleAttrs: Record<string, string> = {
        class: INLINE_RULE_CLASS,
        'data-inline-rule': JSON.stringify(rule),
      }
      if (node.attrs.leadRule) ruleAttrs['data-lead-rule'] = '1'
      const decls = inlineRuleDecls(rule)
      if (decls.length > 0) ruleAttrs.style = decls.join(';')
      return ['span', ruleAttrs]
    }
    const alt = drawingAltOf(String(node.attrs.xml ?? ''))
    const attrs: Record<string, string> = {
      'data-inline-image': '1',
      ...(alt?.decorative ? { 'data-decorative': '1' } : {}),
      ...(node.attrs.imageHref ? { 'data-image-href': node.attrs.imageHref } : {}),
      class: 'doc-inline-img',
      alt: alt?.text ?? '',
      src: String(node.attrs.dataUrl),
    }
    const w = Number(node.attrs.widthPx)
    const h = Number(node.attrs.heightPx)
    const styles: string[] = []
    if (w > 0) styles.push(`width:${w}px`, h > 0 ? `height:${h}px` : 'height:auto')
    // new bytes are the picture as cropped
    const crop = node.attrs.replace ? undefined : drawingCrop(String(node.attrs.xml ?? ''))
    if (crop && Math.min(crop.l, crop.t, crop.r, crop.b) >= 0) {
      const sides = [crop.t, crop.r, crop.b, crop.l].map((v) => `${(v * 100).toFixed(2)}%`)
      styles.push(`object-view-box:inset(${sides.join(' ')})`)
    }
    const ib = node.attrs.border as { color: string; widthPt: number } | null
    if (ib) {
      // picture outline (document data, not chrome)
      styles.push(
        `border:${((ib.widthPt * 96) / 72).toFixed(1)}px solid #${String(ib.color).replace(/[^0-9A-Fa-f]/g, '')}`,
      )
    }
    const filterCss = pictureFilterCss(node.attrs.effects, Number(node.attrs.rotDeg ?? 0))
    if (filterCss) styles.push(filterCss)
    const xf = pictureTransformFns(node.attrs.rotDeg, node.attrs.flipH, node.attrs.flipV)
    const px = (v: number) => `${v.toFixed(1)}px`
    const wrap = node.attrs.wrap as string | null
    const relV = node.attrs.relV as string | null
    const pageRelV = relV === 'page' || relV === 'margin'
    const { at: fromBase, shift } = pictureX(node.attrs.relH, 'var(--pic-ind,0px)')
    if (wrap === 'front' || wrap === 'behind') {
      // no-wrap / behind-text anchor: absolute overlay at the anchor offset from
      // the hosting paragraph's origin (styles.css positions that paragraph;
      // zero flow footprint, like Word); behind-text drops under the flow via
      // z-index (Word paints it at full opacity)
      const left = Number(node.attrs.offsetXEmu ?? 0) / EMU_PER_PX
      const top = Number(node.attrs.offsetYEmu ?? 0) / EMU_PER_PX
      // positive offsets ride on transform, not left/top: an off-page anchor
      // position must not create layout overflow — print layout hoists
      // absolutely positioned boxes to the page fragmentainer where no
      // ancestor clip applies, and Chromium's fit-to-paper shrink then scales
      // the whole export down. Negative offsets stay in layout: pulling a
      // page-wide picture's static box right would create that same overflow.
      const lx = Math.min(left, 0)
      const ty = Math.min(top, 0)
      // page-relative Y in content-area coordinates; pagination re-pins it on the anchor's page
      const dy =
        relV === 'page' ? `calc(${px(top - ty)} - var(--doc-margin-top,0px))` : px(top - ty)
      styles.push(
        `position:absolute;left:${px(lx)};top:${px(ty)}`,
        `transform:translate(${fromBase(left - lx)}, ${dy})${xf.length ? ` ${xf.join(' ')}` : ''}`,
        'max-width:none',
        `z-index:${floatZIndex(wrap, Number(node.attrs.z ?? 0))}`,
      )
      attrs.style = styles.join(';')
      if (wrap === 'behind') attrs.class += ' doc-inline-img--behind'
      if (pageRelV) {
        attrs['data-page-rel-v'] = '1'
        if (relV === 'page') attrs['data-page-rel-from'] = 'page'
      }
      return [
        'span',
        { class: 'doc-inline-img-anchor', 'data-inline-image-anchor': '1' },
        ['img', attrs],
      ]
    }
    if (xf.length) styles.push(`transform:${xf.join(' ')}`)
    // the picture keeps its extent box (turned about its centre) while the
    // flow reserves the quarter-turned bounding box; floats keep their own
    // side pinned and grow toward the text
    const qt = quarterTurnInsetPx(w, h, node.attrs.rotDeg)
    // the column clamp must meet the turned bounding box, not the unturned extent
    if (qt) styles.push('max-width:none')
    // topBottom is a centred block: its visual centre is the box centre, so
    // only the stylesheet's 2px band gap needs carrying
    const bandGap = wrap === 'topBottom' ? 2 : 0
    const margin: Record<'top' | 'right' | 'bottom' | 'left', string | null> = {
      top: qt ? px(qt + bandGap) : null,
      right: qt && !wrap ? px(-qt) : null,
      bottom: qt ? px(qt + bandGap) : null,
      left: qt && !wrap ? px(-qt) : null,
    }
    // square/tight/through wrap → real CSS float so the surrounding text wraps;
    // topBottom → block line of its own
    if (wrap) attrs.class += ` doc-inline-img--wrap-${wrap}`
    // free-position floats honor the numeric posOffset X like the block-image
    // path: X measures from the column start; right floats convert it to a
    // right-edge inset so the picture is not stuck flush against the margin
    const tx = node.attrs.offsetXEmu != null ? Number(node.attrs.offsetXEmu) / EMU_PER_PX : null
    if (tx != null && wrap) {
      if (wrap.endsWith('-right') && w > 0) {
        margin.right = `calc(100% - ${px(tx + w)}${shift})`
        styles.push('max-width:none')
      } else if (wrap.endsWith('-left')) {
        margin.left = fromBase(tx)
        styles.push('max-width:none')
      } else if (wrap === 'topBottom') {
        // an explicit X replaces the centred slot; a page-edge X is in content-area
        // coordinates once the left margin comes off (docs-word-fidelity.md, 7)
        // (a quarter-turned picture's visual starts its inset further in, as in protected-spec)
        margin.left = fromBase(tx + qt)
        styles.push('max-width:none')
      }
    }
    // an X aligned in the column or margin (a gallery place, or a wrap change's column align)
    const alignH =
      tx == null &&
      (node.attrs.posH ??
        /<wp:positionH relativeFrom="(?:column|margin)">\s*<wp:align>(\w+)/.exec(
          String(node.attrs.xml),
        )?.[1])
    if (wrap?.endsWith('-left') && alignH === 'left') margin.left = fromBase(0)
    else if (wrap?.endsWith('-left') && alignH === 'center')
      margin.left = `calc(50% - ${px(w / 2)} + (var(--pic-ind-r,0px) - var(--pic-ind,0px)) / 2)`
    else if (wrap?.endsWith('-right') && alignH === 'right')
      margin.right = 'calc(0px - var(--pic-ind-r,0px))'
    let sliverGuard: string | null = null
    let pageBandY: number | undefined
    const posV = node.attrs.posV as string | null
    const sideBand =
      /-(?:left|right)$/.test(wrap ?? '') && (!!posV || (pageRelV && node.attrs.offsetYEmu != null))
    if (wrap) {
      const distancePx = (attr: string): number | null =>
        node.attrs[attr] != null ? Number(node.attrs[attr]) / EMU_PER_PX : null
      const top = distancePx('wrapDistTopEmu')
      const bottom = distancePx('wrapDistBottomEmu')
      const left = distancePx('wrapDistLeftEmu')
      const right = distancePx('wrapDistRightEmu')
      if (top != null) margin.top = px(top + qt)
      if (bottom != null) margin.bottom = px(bottom + qt)
      // A side float at a page or margin Y takes the same band, as wide as the picture
      // (docs-picture-tab-ui.md); a gallery place is aligned by pagination.
      if (
        sideBand ||
        (wrap === 'topBottom' &&
          pageRelV &&
          node.attrs.offsetYEmu != null &&
          /<wp:wrapTopAndBottom\b/.test(String(node.attrs.xml)))
      ) {
        // The page offset places the picture. The exclusion starts above it by
        // the top wrap distance and the overhang of a quarter turn.
        const inset = (top ?? 0) + qt
        pageBandY = posV ? 0 : Number(node.attrs.offsetYEmu) / EMU_PER_PX - inset
        margin.top = px(inset)
        margin.bottom = px((bottom ?? 0) + qt)
        styles.push('pointer-events:auto')
      }
      // the stylesheet's 12px text-side gap stands in for a missing distance
      if (wrap.endsWith('-right') && (left != null || qt)) margin.left = px((left ?? 12) - qt)
      if (wrap.endsWith('-left') && (right != null || qt)) margin.right = px((right ?? 12) - qt)
      if (tx != null && wrap !== 'topBottom') {
        sliverGuard = wrapSliverGuardCss(wrap, tx + qt, qt ? h : w, right, qt, shift)
      }
      // paragraph-relative posOffset Y: the float (and its text exclusion)
      // starts that far below the anchor line; position wins over distT. A
      // page/margin-relative Y is the band's
      const ty =
        node.attrs.offsetYEmu != null && !pageRelV ? Number(node.attrs.offsetYEmu) / EMU_PER_PX : 0
      if ((ty !== 0 || qt) && wrap !== 'topBottom' && !sideBand) {
        // the offset places the extent box, whose unturned top is the img box
        // top; the turned visual (Word's exclusion) starts an inset above it
        margin.top = px(ty)
        // a float excludes its whole margin box: without a shape the lines
        // above the picture (Word lays them at full width) would shorten too
        if (ty - qt > 0) styles.push(`shape-outside:inset(${px(ty - qt)} 0 0 0)`)
        // clampCellImageTops fills --cell-lift once the cell top is measured
        if (ty < 0 && !/layoutInCell="(?:0|false)"/.test(String(node.attrs.xml ?? ''))) {
          margin.top = `calc(${px(ty)} + var(--cell-lift,0px))`
          attrs['data-cell-lift'] = '1'
        }
      }
    }
    // positionV line/center: lift so the picture centers on the anchor line
    // (0.75em ≈ half a single-spaced line) instead of hanging below it
    if (node.attrs.lineCenterV && h > 0) margin.top = `calc(0.75em - ${px(h / 2)})`
    // an in-line picture's line snaps to whole grid cells (doc-style-css)
    if (!wrap && !qt && !node.attrs.lineCenterV && h > 0) styles.push(`--doc-obj-h:${px(h)}`)
    // a side band floats in the picture's place, so its X and text-side gap move onto it
    const band: string[] = []
    if (sideBand) {
      const right = wrap!.endsWith('-right')
      band.push(
        `float:${right ? 'right' : 'left'}`,
        `margin-left:${margin.left ?? (right ? '12px' : '0px')}`,
        `margin-right:${margin.right ?? (right ? '0px' : '12px')}`,
      )
      if (sliverGuard) band.push(sliverGuard)
      margin.left = margin.right = '0px'
      sliverGuard = null
      styles.push('float:none')
    }
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      if (margin[side] != null) styles.push(`margin-${side}:${margin[side]}`)
    }
    if (sliverGuard) styles.push(sliverGuard)
    if (styles.length) attrs.style = styles.join(';')
    if (pageBandY !== undefined)
      return [
        'span',
        {
          class: 'doc-inline-img-band',
          'data-tblp-vy': String(pageBandY),
          'data-tblp-vanchor': posV ? 'margin' : relV!,
          ...(posV ? { 'data-tblp-vspec': posV } : {}),
          style: `${sideBand ? `${BAND_SHIFT_CSS};${band.join(';')}` : PAGE_BAND_FLOAT_CSS};position:relative;z-index:1;pointer-events:none`,
        },
        ['img', attrs],
      ]
    return ['img', attrs]
  },
})

/**
 * Atomic inline formula flowing with the text. `omml` is the exact <m:oMath>
 * fragment that saves verbatim, in its <m:oMathPara> for a display equation, which
 * takes a line of its own; `mathml` renders natively in Chromium;
 * `latex` is kept for editor-created formulas so double-click can re-edit.
 */
export const DocInlineMath = Node.create({
  name: 'docInlineMath',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      // never read from pasted HTML: omml saves verbatim into the document XML,
      // and markup from a clipboard must not reach the node view. Only an equation
      // copied within GladOffice comes back, from its token (math-clipboard.ts).
      omml: { default: '', parseHTML: (el) => heldMath(el)?.omml ?? '' },
      mathml: { default: '', parseHTML: () => '' },
      latex: { default: null as string | null, parseHTML: (el) => heldMath(el)?.latex ?? null },
      /** flat token strip (word count / AI read fallback) */
      text: { default: '', parseHTML: (el) => heldMath(el)?.text ?? '' },
      kept: KEPT_ATTR,
      /** a copy's token, only in the copied HTML; never read back */
      clip: { default: null as string | null, parseHTML: () => null },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-inline-math]' }]
  },
  renderText({ node }) {
    return String(node.attrs.text ?? '')
  },
  renderHTML({ node }) {
    return ['span', inlineMathDomAttrs(node), String(node.attrs.text ?? '')]
  },
  addNodeView() {
    return ({ editor, node, getPos, decorations }) => {
      let currentNode = node
      const dom = document.createElement('span')
      const render = (decos: readonly Decoration[]) => {
        // set by the line-factor plugin, which sees what stands beside the equation
        const alone = decos.some((deco) => deco.spec.displayMath)
        // the view may be updated to another equation, which is not a display one
        dom.removeAttribute('data-display')
        for (const [key, value] of Object.entries(inlineMathDomAttrs(currentNode, alone))) {
          dom.setAttribute(key, value)
        }
        // rebuilt from the OMML by the escaping converter, never a stored markup string
        const omml = String(currentNode.attrs.omml ?? '')
        const mathml = omml ? inlineMathML(omml, alone) : ''
        if (mathml) dom.innerHTML = trustedHtml(mathml)
        else dom.textContent = String(currentNode.attrs.text ?? '')
      }
      render(decorations as readonly Decoration[])
      dom.addEventListener('dblclick', () => {
        // the LaTeX it was typed with, or read from a file's OMML (docs/spec/equations.md, 2)
        const latex = inlineMathLatex(currentNode.attrs)
        const pos = (getPos as () => number | undefined)()
        // the dialog writes to the document, whose schema a box's editor has only a part of
        if (latex && typeof pos === 'number' && editor.schema.nodes.docProtected) {
          window.dispatchEvent(
            new CustomEvent('ai-docs-edit-inline-math', {
              detail: { pos, latex: String(latex), kind: 'inline' },
            }),
          )
        }
      })
      return {
        dom,
        update: (n: PmNode, decos: readonly Decoration[]) => {
          if (n.type.name !== 'docInlineMath') return false
          currentNode = n
          render(decos)
          return true
        },
      }
    }
  },
})

function inlineMathDomAttrs(
  node: { attrs: Record<string, unknown> },
  alone = false,
): Record<string, string> {
  const display = displayMathAlign(String(node.attrs.omml ?? '')) ?? (alone && 'center')
  return {
    'data-inline-math': '1',
    ...(display ? { 'data-display': display } : {}),
    ...(node.attrs.clip ? { 'data-math-clip': String(node.attrs.clip) } : {}),
    class: 'doc-inline-math',
    title: inlineMathLatex(node.attrs)
      ? t('editorEquationEditHint', { latex: String(inlineMathLatex(node.attrs)) })
      : t('editorEquation'),
  }
}

export const DocHardBreak = Node.create({
  name: 'hardBreak',
  inline: true,
  group: 'inline',
  selectable: false,
  linebreakReplacement: true,
  // a break-only run (page break with its own rPr) keeps its formatting as marks
  marks: '_',
  addAttributes() {
    return {
      // in-paragraph page break (w:br w:type="page"): the pagination engine turns the page at its line
      pageBreak: { default: false },
      // column break (w:br w:type="column"): next column, or next page in a single-column section
      colBreak: { default: false },
      // text wrapping break (w:br w:type="textWrapping" w:clear="all"): the next line starts below the floats
      wrapBreak: { default: false },
      // a line end of a Markdown source: shown as one, a space to the agent and in Word
      softBreak: { default: false },
    }
  },
  parseHTML() {
    return [
      { tag: 'br.doc-page-br', attrs: { pageBreak: true } },
      { tag: 'br.doc-col-br', attrs: { colBreak: true } },
      { tag: 'br.doc-wrap-br', attrs: { wrapBreak: true } },
      {
        tag: 'br.doc-soft-br',
        // pasted into any other document it is the break it is shown as
        getAttrs: () => !!this.editor?.state.doc.attrs.markdownId && { softBreak: true },
      },
      { tag: 'br' },
    ]
  },
  renderHTML({ node }) {
    const kind = ['page', 'col', 'wrap', 'soft'].find((name) => node.attrs[`${name}Break`])
    return kind ? ['br', { class: `doc-${kind}-br` }] : ['br']
  },
  addKeyboardShortcuts() {
    return {
      // the break takes the formatting typing would (bold, a link), so the run or the
      // hyperlink around it is not split by a plain break
      'Shift-Enter': () =>
        this.editor.commands.command(({ tr, state, dispatch }) => {
          const marks = state.storedMarks ?? state.selection.$from.marks()
          if (dispatch) {
            tr.replaceSelectionWith(this.type.create(null, null, marks), false)
            tr.setStoredMarks(marks)
            tr.scrollIntoView()
          }
          return true
        }),
    }
  },
})

/**
 * Paragraph node for textbox sub-editors. Named docParagraph on purpose so
 * ribbon paragraph commands (updateAttributes('docParagraph', ...)) work
 * unchanged whether they target the main editor or a textbox.
 */
export const TextboxParagraph = Node.create({
  name: 'docParagraph',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return {
      styleId: { default: null as string | null },
      align: { default: null as string | null },
      lineSpacing: { default: null as number | null },
      lineRule: { default: null as string | null },
      lineRawTwips: { default: null as number | null },
      snapToGrid: { default: null as boolean | null },
      indentLeft: { default: null as number | null },
      indentRight: { default: null as number | null },
      indentFirstLine: { default: null as number | null },
      spaceBefore: { default: null as number | null },
      spaceAfter: { default: null as number | null },
      spaceBeforeAuto: { default: null as boolean | null },
      spaceAfterAuto: { default: null as boolean | null },
      shadingFill: { default: null as string | null },
      shadingDisplay: { default: null as string | null },
      shadingClear: { default: null as boolean | null },
      borders: { default: null as string | null },
      bidi: { default: null as boolean | null },
      bidiInherited: { default: null as boolean | null },
      listMarker: { default: null as TextboxListMarker | null },
    }
  },
  parseHTML() {
    return [{ tag: 'div.doc-textbox-para' }, { tag: 'p' }]
  },
  renderHTML({ node }) {
    // same line strut rules as the main editor's blockAttrs (Word applies the
    // typed line grid inside textboxes too; w:snapToGrid=0 opts out): without
    // them every CJK textbox line inherited the body's grid pixel value
    const lineRule = (node.attrs.lineRule as 'auto' | 'atLeast' | 'exact' | null) ?? undefined
    const lineRawTwips =
      node.attrs.lineRawTwips != null ? Number(node.attrs.lineRawTwips) : undefined
    const lineSpacing = node.attrs.lineSpacing ? Number(node.attrs.lineSpacing) : undefined
    const marker = node.attrs.listMarker as TextboxListMarker | null
    const classes = ['doc-textbox-para']
    // an empty list paragraph keeps its line box: Word still shows the marker
    if (node.content.size === 0 && !marker) classes.push('doc-textbox-para-empty')
    if ((lineRule === 'exact' && lineRawTwips) || lineRule === 'atLeast')
      classes.push('doc-lh-fixed')
    if (node.attrs.snapToGrid === false) classes.push('doc-nosnap')
    const attrs: Record<string, string> = { class: classes.join(' ') }
    if (node.attrs.styleId) attrs['data-style'] = String(node.attrs.styleId)
    if (node.attrs.bidi ?? node.attrs.bidiInherited) attrs.dir = 'rtl'
    const fontStyles: string[] = []
    if (node.textContent && !isSpaceOnlyParagraph(node)) {
      fontStyles.push(`--doc-line-factor:${paraLineFactor(node)}`)
      const fam = paraDeclaredFontFamily(node)
      if (fam) fontStyles.push(`font-family:${fam}`)
      const strut = explicitStrutHalfPoints(node)
      if (strut) fontStyles.push(...strutFontCss(strut))
    } else if (node.textContent) {
      // space-only: the mark sizes the line with the Latin factor, never the space run
      fontStyles.push('--doc-line-factor:var(--doc-line-factor-latin,1.2)')
    }
    const mult = cssAutoLineMult(lineRule, lineRawTwips, lineSpacing)
    const leadTop = cssLeadTop(lineRule, lineRawTwips, lineSpacing)
    if (marker) attrs['data-marker'] = marker.text
    if (marker?.picBulletSrc) attrs['data-marker-pic'] = ''
    // Word precedence: the paragraph's own w:ind (an explicit 0 included), else the numbering
    // level's, else the style's
    const indentLeft = (node.attrs.indentLeft as number | null) ?? marker?.indentLeft ?? null
    const ownFirstLine = node.attrs.indentFirstLine as number | null
    const firstLine = Number(ownFirstLine ?? marker?.firstLine ?? -(marker?.hanging ?? 0))
    const hanging = marker && firstLine < 0 ? -firstLine : 0
    // no hanging area at all: Word runs the marker to the next default tab stop (0.5in)
    const markerTab = marker && !hanging && firstLine <= 0 ? ';--li-tab:36pt' : ''
    const shdBg = hexColor(node.attrs.shadingDisplay ?? node.attrs.shadingFill)
    const styles = [
      node.attrs.align ? textAlignDecl(String(node.attrs.align)) : '',
      ...fontStyles,
      cssLineHeight(lineRule, lineRawTwips, lineSpacing)
        ? `line-height:${cssLineHeight(lineRule, lineRawTwips, lineSpacing)}`
        : '',
      cssExactLineCap(lineRule, lineRawTwips)
        ? `--doc-lh-cap:${cssExactLineCap(lineRule, lineRawTwips)}`
        : '',
      // explicit single (mult 1) still overrides an inherited style/doc multiple
      mult ? `--doc-line-mult:${mult}` : '',
      leadTop ? `--doc-lead-top:${leadTop}` : '',
      node.attrs.snapToGrid === false ? '--doc-grid-pitch:0.0001px' : '',
      // logical sides: w:ind left/right swap in bidi paragraphs (Word), and the marker box hangs
      // on the inline-start side
      indentLeft != null ? `margin-inline-start:${indentLeft / 20}pt` : '',
      node.attrs.indentRight != null
        ? `margin-inline-end:${Number(node.attrs.indentRight) / 20}pt`
        : '',
      // a list marker owns the hanging area (a positive first line instead puts the marker at
      // the first-line position); the style's first-line indent must not shift the text
      marker
        ? `--li-hang:${hanging / 20}pt;text-indent:${firstLine > 0 ? firstLine / 20 : 0}pt${markerTab}`
        : ownFirstLine != null
          ? `text-indent:${Number(ownFirstLine) / 20}pt`
          : '',
      marker?.szHalfPoints ? `--li-marker-size:${marker.szHalfPoints / 2}pt` : '',
      marker?.picBulletSrc ? `--li-marker-pic:url("${marker.picBulletSrc}")` : '',
      ...(marker?.symbol ? substituteMarkerStyles(marker.text) : []),
      // after the substitute's --li-marker-lh:0 so the oversized height wins, as in the body list
      marker?.oversized ? MARKER_NATURAL_LINE_HEIGHT : '',
      node.attrs.spaceBeforeAuto
        ? `margin-top:${WORD_AUTO_SPACING_PT}pt`
        : node.attrs.spaceBefore != null
          ? `margin-top:${Number(node.attrs.spaceBefore) / 20}pt`
          : '',
      node.attrs.spaceAfterAuto
        ? `margin-bottom:${WORD_AUTO_SPACING_PT}pt`
        : node.attrs.spaceAfter != null
          ? `margin-bottom:${Number(node.attrs.spaceAfter) / 20}pt`
          : '',
      shdBg
        ? `background-color:#${shdBg};${dkBackground(`#${shdBg}`)}`
        : node.attrs.shadingClear
          ? 'background-color:transparent'
          : '',
    ]
      .filter(Boolean)
      .join(';')
    if (styles) attrs.style = styles
    {
      const ink = fillInk(shdBg)
      if (ink) attrs['data-ink'] = ink
    }
    return ['div', attrs, 0]
  },
})

/** shared with the main editor: same mark names, so ribbon commands route 1:1 */
export const textboxSubExtensions = withHtmlInertAttributes([
  Node.create({ name: 'doc', topNode: true, content: 'block+' }),
  DocText,
  DocHardBreak,
  TextboxParagraph,
  TabStopExtension,
  InactiveSelectionExtension,
  PressSelectionSync,
  // inline pictures inside textbox paragraphs (form checkboxes): without the
  // node the sub-editor drops them on load and the first commit loses them
  DocInlineImage,
  // a box with one of these loads empty without its node
  DocNoteRef,
  DocInlineMath,
  DocRuby,
  DocEqLayout,
  DocXeMark,
  BoldMark,
  ItalicMark,
  UnderlineMark,
  StrikeMark,
  LinkMark,
  // research-report sidebars keep PAGE/date/REF fields inside textbox tables;
  // without these marks the whole box fails to load into the sub-editor
  RefFieldMark,
  InstrFieldMark,
  SymMark,
  CtrlCheckboxMark,
  InlineSdtMark,
  DocPtabMark,
  CheckboxToggleExtension,
  TextStyleMark,
  FormatOffClearExtension,
  BookmarkMark,
  CommentMark,
  InsMark,
  DelMark,
  // a tracked format change in a box (Comment042) otherwise fails the whole box's load
  RprChangeMark,
  RevisionOriginalExtension,
  DocsUndoRedo,
  AutoDirectionExtension,
])
