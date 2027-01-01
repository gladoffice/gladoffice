// SPDX-License-Identifier: Apache-2.0
// PPTX export: text boxes and their paragraphs (export.ts).
import {
  hrefLink,
  HANGUL,
  keepsWords,
  LIST_INDENT,
  withPageNumber,
  resolveStyle,
  textParagraphs,
  type TextElement,
  type TextParagraph,
} from '@gladoffice/artboard/model'
import {
  addElement,
  escapeXmlAttr,
  ensureRunLinkRels,
  setElementTextBodyProps,
  type OpenedPptx,
  type Paragraph,
  type TextRun,
} from '@gladoffice/pptx-engine'
import { fallbackRuns } from '@gladoffice/fonts/fallback'
import { widthFamily } from '@gladoffice/fonts/width'
import { SHOW_ACTIONS } from './show-links'
import { emu, hexColor, ptFromPx } from './units'
import { addEffects, colorXml, effectXml } from './export-shapes'
import { offset, rotate, withOpacity } from './export-paint'

/**
 * A run's `href` in the engine's encoding: `page:<id>` as `slide:N`, `show:<step>` as the
 * PowerPoint show action (`action:nextslide`…), a web address as it is; undefined drops it
 */
export function engineRunLink(href: string, pages: readonly string[]): string | undefined {
  const link = hrefLink(href)
  if (!link) return undefined
  if ('show' in link) return `action:${SHOW_ACTIONS[link.show]}`
  if ('url' in link) return link.url
  const at = pages.indexOf(link.page)
  return at >= 0 ? `slide:${at}` : undefined
}

/** a list marker's own colour and size (% of the text) */
const markerLook = (el: TextElement) => ({
  ...(el.bulletColor && hexColor(el.bulletColor)
    ? { color: hexColor(el.bulletColor)!.slice(0, 7) }
    : {}),
  ...(el.bulletSize && el.bulletSize !== 100 ? { sizePct: el.bulletSize } : {}),
})

/** An imported paragraph's own marker as PowerPoint's (docs/spec/pptx-mapping.md): its
 * scheme or character, font, colour and size, and its hanging indent. A picture marker is
 * written as a bullet in its colour. */
function ownMarker(m: NonNullable<TextParagraph['marker']>): Partial<Paragraph> {
  const color = m.color && hexColor(m.color) ? { color: hexColor(m.color)!.slice(0, 7) } : {}
  const look = {
    ...(m.fontFamily ? { font: m.fontFamily } : {}),
    ...color,
    ...(m.fontSize ? { sizePt: ptFromPx(m.fontSize) } : {}),
  }
  const bullet: Paragraph['bullet'] = m.numType
    ? {
        type: 'number',
        numType: m.numType,
        ...(m.startAt && m.startAt > 1 ? { startAt: m.startAt } : {}),
        ...look,
      }
    : m.text || m.image
      ? { type: 'char', char: m.text || '•', ...look }
      : { type: 'none' }
  return { marL: emu(m.indent), indent: emu(m.x - m.indent), bullet }
}

/** Every run written in full: the blank master has no text styles to inherit. */
export function paragraphs(
  el: TextElement,
  hyperlink: (href: string) => string | undefined = () => undefined,
  /** a run is split where its script fallback changes (docs/spec/fonts.md, Script fallback) */
  fallback = true,
): Paragraph[] {
  const out: Paragraph[] = []
  let next = el.numberStart ?? 1
  let startAt = next
  for (const p of textParagraphs(el)) {
    const written = writtenParagraph(el, p, hyperlink, fallback)
    const prev = out[out.length - 1]
    // Slides counts across levels. PowerPoint starts a separate sequence at each level.
    if (!p.marker && written.bullet?.type === 'number') {
      if (written.level !== prev?.level) startAt = next
      if (startAt > 1) written.bullet.startAt = startAt
      if (p.runs.some((r) => r.text.trim())) next++
    }
    // the line after a soft break goes back into its paragraph, after an <a:br/>
    if (p.marker?.soft && prev) prev.runs.push({ text: '\n' }, ...written.runs)
    else out.push(written)
  }
  return out
}

function writtenParagraph(
  el: TextElement,
  paragraph: TextParagraph,
  hyperlink: (href: string) => string | undefined,
  fallback: boolean,
): Paragraph {
  const korean = keepsWords(el.text)
  const level = paragraph.level ?? 0
  const step = LIST_INDENT * el.fontSize
  const hanging =
    el.listStyle && el.listStyle !== 'none' ? (step * (el.bulletSize ?? 100)) / 100 : 0
  return {
    align: paragraph.align ?? el.align,
    // a paragraph's own spacing (px) and list level (schema 3)
    ...(paragraph.spaceBefore ? { spaceBefore: ptFromPx(paragraph.spaceBefore) } : {}),
    ...(paragraph.spaceAfter ? { spaceAfter: ptFromPx(paragraph.spaceAfter) } : {}),
    ...(level ? { level } : {}),
    ...(level || hanging ? { marL: emu(level * step + hanging) } : {}),
    ...(hanging ? { indent: -emu(hanging) } : {}),
    // a right-to-left paragraph (PowerPoint's paragraph direction)
    ...(paragraph.rtl ? { rtl: true } : {}),
    lineHeight: Math.round((el.lineHeight / 1.2) * 100),
    ...(el.listStyle === 'bullet'
      ? { bullet: { type: 'char' as const, char: el.bulletChar ?? '•', ...markerLook(el) } }
      : {}),
    ...(el.listStyle === 'number'
      ? {
          bullet: {
            type: 'number' as const,
            numType: el.numberStyle ?? 'arabicPeriod',
            ...markerLook(el),
          },
        }
      : {}),
    ...(paragraph.marker ? ownMarker(paragraph.marker) : {}),
    runs: paragraph.runs.flatMap((run): TextRun[] => {
      const style = resolveStyle(el, run)
      const pt = ptFromPx(style.fontSize)
      // PowerPoint fades a text box in its letters' colour
      const color = withOpacity(style.color, el.opacity ?? 1)
      // the box's Highlight lies under every run without its own; a clear colour marks nothing
      const highlight = hexColor(style.highlight || el.backgroundColor || '')
      const written: TextRun = {
        text: run.text,
        // all caps is a run property in PowerPoint: the letters stay as typed
        ...(style.textTransform === 'uppercase' ? { capExplicit: 'all' } : {}),
        fontSize: pt,
        // PowerPoint has no width: a hosted narrower sibling where one is nearer (editors.md)
        fontFamily: widthFamily(style.fontFamily, style.fontStretch),
        bold: style.fontWeight >= 600,
        italic: style.italic,
        underline: style.underline,
        strike: style.strike,
        ...(color ? { color: color.slice(0, 7) } : {}),
        ...(color?.length === 9 ? { colorNodeXml: colorXml(color)! } : {}),
        ...(style.letterSpacing ? { letterSpacing: style.letterSpacing * pt } : {}),
        // PowerPoint's own superscript and subscript offsets
        ...(style.baseline === 'super' ? { baseline: 30 } : {}),
        ...(style.baseline === 'sub' ? { baseline: -25 } : {}),
        ...(highlight && highlight.slice(7) !== '00' ? { highlight: highlight.slice(0, 7) } : {}),
        // the box's text outline (WordArt) on every run
        ...(el.strokeWidth && el.strokeColor && hexColor(el.strokeColor)
          ? {
              outline: {
                color: hexColor(el.strokeColor)!.slice(0, 7),
                widthEmu: emu(el.strokeWidth),
              },
            }
          : {}),
        ...(style.href && hyperlink(style.href) ? { hyperlink: hyperlink(style.href) } : {}),
      }
      const pieces = fallback
        ? fallbackRuns(written.fontFamily!, run.text)
        : [{ text: run.text, family: written.fontFamily }]
      return pieces.map((piece) => ({
        ...written,
        text: piece.text,
        fontFamily: piece.family,
        // PowerPoint keeps Korean words whole only in text tagged as Korean
        ...(korean && HANGUL.test(piece.text) ? { lang: 'ko-KR' } : {}),
      }))
    }),
  }
}

/** The layout placeholder a text box is written as (`<p:ph type idx>`). */
export interface PlaceholderSlot {
  type: string
  idx: string
  /** the layout placeholder's font and colour (`#RRGGBB`), which runs in them inherit
   * (only on a layout the export wrote itself: masters-export.ts) */
  inherits?: { font?: string; color?: string }
}

export function text(
  opened: OpenedPptx,
  index: number,
  el: TextElement,
  pages: string[],
  ph?: PlaceholderSlot,
): void {
  const slide = opened.deck.slides[index]!
  // a slide number or date box is PowerPoint's field, its cached text the number or date
  const shown = withPageNumber(el, index + 1)
  const written = el.field
    ? paragraphs(shown).map((p) => ({
        ...p,
        // one field run: its text is the number or date PowerPoint fills in
        runs: p.runs.slice(0, 1).map((r) => ({
          ...r,
          text: shown.text,
          field: el.field === 'date' ? (el.fieldType ?? 'datetime1') : 'slidenum',
        })),
      }))
    : paragraphs(el, (href) => engineRunLink(href, pages))
  // linked runs need their relationships before the box is written
  ensureRunLinkRels(opened, index, written)
  // on a layout the export wrote, a first-level run in its placeholder's font or colour
  // inherits it, so a change to the master's reaches the slide (a link keeps its colour)
  const inherits = ph?.inherits
  if (inherits)
    for (const p of written)
      if (!p.level)
        p.runs = p.runs.map((r) => ({
          ...r,
          ...(r.fontFamily && r.fontFamily === inherits.font ? { fontImplicit: true } : {}),
          ...(r.color && r.color === inherits.color && !r.hyperlink
            ? { colorInherited: true }
            : {}),
        }))
  // a placeholder takes what the box does not say from its layout: say it all (no list,
  // indent or spacing; the top), and an empty one keeps no text for its prompt to show
  const own = ph
    ? written.map((p) => ({
        ...p,
        marL: p.marL ?? 0,
        indent: p.indent ?? 0,
        spaceBefore: p.spaceBefore ?? 0,
        spaceAfter: p.spaceAfter ?? 0,
        bullet: p.bullet ?? { type: 'none' as const },
        ...(el.text ? {} : { runs: [] }),
      }))
    : written
  const added = addElement(slide, {
    kind: 'textbox',
    offset: offset(el),
    paragraphs: own,
    bodyPr: {
      ...(ph ? { anchor: 't' as const } : {}),
      // the box's internal margins (new artboard text has none)
      insetsEmu: {
        l: emu(el.insets?.l ?? 0),
        t: emu(el.insets?.t ?? 0),
        r: emu(el.insets?.r ?? 0),
        b: emu(el.insets?.b ?? 0),
      },
      wrap: el.wrap === false ? 'none' : 'square',
      // a fixed-height box keeps its text top, middle or bottom (schema 3)
      ...(el.autoHeight === false && el.verticalAlign && el.verticalAlign !== 'top'
        ? { anchor: el.verticalAlign === 'middle' ? ('ctr' as const) : ('b' as const) }
        : {}),
    },
  })
  // a fixed-height box stays fixed or shrinks its text; the engine makes new text boxes grow
  const shrink = el.autofit === 'shrink'
  if (el.autoHeight === false || shrink)
    setElementTextBodyProps(slide, added.id, { autofit: shrink ? 'shrink' : 'none' })
  // PowerPoint's cached scale of a shrinking box (its sizes stay nominal)
  const scale = shrink && el.fontScale && el.fontScale < 1 ? el.fontScale : 0
  const reduction = shrink && el.lnSpcReduction ? el.lnSpcReduction : 0
  if (scale || reduction) {
    const live = slide.elements.find((e) => e.id === added.id)
    const attrs =
      (scale ? ` fontScale="${Math.round(scale * 100000)}"` : '') +
      (reduction ? ` lnSpcReduction="${Math.round(reduction * 100000)}"` : '')
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        '<a:normAutofit/>',
        `<a:normAutofit${attrs}/>`,
      )
  }
  // text direction and columns
  if (el.vertical)
    setElementTextBodyProps(slide, added.id, {
      vert: el.vertical === 'stacked' ? 'wordArtVert' : el.vertical,
    })
  // WordArt warp: <a:prstTxWarp> is the body's first child (before the autofit)
  if (el.warp) {
    const live = slide.elements.find((e) => e.id === added.id)
    const adj = Object.entries(el.warp.adj ?? {})
      .map(([k, v]) => `<a:gd name="${k}" fmla="val ${Math.round(v)}"/>`)
      .join('')
    const warp = `<a:prstTxWarp prst="${el.warp.preset}">${adj ? `<a:avLst>${adj}</a:avLst>` : '<a:avLst/>'}</a:prstTxWarp>`
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        /<a:bodyPr\b([^>]*?)(\/?)>/,
        (_m, attrs: string, empty: string) =>
          empty ? `<a:bodyPr${attrs}>${warp}</a:bodyPr>` : `<a:bodyPr${attrs}>${warp}`,
      )
  }
  if ((el.columns ?? 1) > 1) {
    const live = slide.elements.find((e) => e.id === added.id)
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        /<a:bodyPr\b/,
        `<a:bodyPr numCol="${el.columns}" spcCol="${emu(el.columnGap ?? 0)}"`,
      )
  }
  rotate(added, el.rotation)
  // a no-fill box's shadow falls on its glyphs
  if (el.shadow) addEffects(slide, added.id, { shadow: el.shadow })
  // a text glow is PowerPoint's Text Effects › Glow: on every run (design-styles.md, Text glow)
  if (el.glow) {
    const glow = effectXml({ glow: el.glow })
    const live = slide.elements.find((e) => e.id === added.id)
    if (glow && live) live.anchor.originalXml = withRunEffects(live.anchor.originalXml, glow)
  }
  if (ph) {
    const live = slide.elements.find((e) => e.id === added.id)
    const attrs =
      (ph.type ? ` type="${escapeXmlAttr(ph.type)}"` : '') +
      (ph.idx ? ` idx="${escapeXmlAttr(ph.idx)}"` : '')
    if (live)
      live.anchor.originalXml = live.anchor.originalXml.replace(
        '<p:cNvSpPr txBox="1"/><p:nvPr/>',
        `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${attrs}/></p:nvPr>`,
      )
  }
}

/** `<a:rPr>` children that come after its effects (CT_TextCharacterProperties order) */
const AFTER_EFFECTS =
  /<a:(highlight|uLnTx|uLn|uFillTx|uFill|latin|ea|cs|sym|hlinkClick|hlinkMouseOver|rtl|extLst)\b/

/** every run's `<a:rPr>` with `<a:effectLst>` holding `effects`, in schema order */
export function withRunEffects(xml: string, effects: string): string {
  const list = `<a:effectLst>${effects}</a:effectLst>`
  return xml.replace(
    /<a:rPr\b([^>]*?)(\/>|>([\s\S]*?)<\/a:rPr>)/g,
    (_m, attrs: string, _end: string, inner: string | undefined) => {
      if (inner === undefined) return `<a:rPr${attrs}>${list}</a:rPr>`
      const at = inner.search(AFTER_EFFECTS)
      const body = at < 0 ? inner + list : inner.slice(0, at) + list + inner.slice(at)
      return `<a:rPr${attrs}>${body}</a:rPr>`
    },
  )
}
