// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  PAGE_MARK,
  type HeaderFooter,
  type HfImage,
  type HfParagraph,
  type Run,
} from '@gladoffice/docx-engine'
import { estimateHfHeight } from '../../line-metrics'
import { makeGapHfEl } from './gap-hf'

/** parsed parts carry PAGE fields as PAGE_MARK; only mark-free values fall back to the user-typed '#' (mirrors HeaderFooterArea) */
export function hfHasMark(value: HeaderFooter | null | undefined, mark: string): boolean {
  const inRuns = (rs: Run[]) => rs.some((r) => r.text.includes(mark))
  return Boolean(
    value?.text.includes(mark) ||
    value?.paras?.some((p) => inRuns(p.runs) || p.cells?.some((c) => c.paras.some(inRuns))),
  )
}

export function hfUsesLegacyHash(value: HeaderFooter): boolean {
  return !!value.pageNumber && !hfHasMark(value, PAGE_MARK)
}

export function hfHasPageField(value: HeaderFooter | null | undefined): boolean {
  return Boolean(value?.pageNumber || hfHasMark(value, PAGE_MARK))
}

const parasText = (paras: HfParagraph[]) =>
  paras
    .flatMap((p) => [...p.runs, ...(p.cells?.flatMap((c) => c.paras.flat()) ?? [])])
    .map((r) => r.text)
    .join('')

/** Page Number: the strip's line with a number goes to `align`; without one, a line of its own
 *  goes above what the strip holds (docs-insert-ui.md, Headers and footers) */
export function hfWithPageNumber(
  value: HeaderFooter | null,
  images: HfImage[] | undefined,
  align: 'left' | 'center' | 'right',
): HeaderFooter {
  const held = value && hfHasVisibleContent(value, images) ? value : { text: '' }
  const number = hfUsesLegacyHash(held) ? '#' : PAGE_MARK
  const lines: HfParagraph[] =
    held.paras ?? (held.text ? [{ align: 'center', runs: [{ text: held.text }] }] : [])
  // `align` does not place what stands in a table, in a box or at a tab, nor a line kept as read
  const placed = (p: HfParagraph) =>
    !p.cells &&
    !p.locked &&
    !p.box &&
    !p.boxAnchored &&
    p.txbxIndex === undefined &&
    parasText([p]).includes(number) &&
    !parasText([p]).includes('\t')
  const paras = lines.some(placed)
    ? lines.map((p) =>
        // a frame has a place of its own: its line leaves it
        !placed(p) ? p : p.frameXAlign ? { align, runs: p.runs } : { ...p, align },
      )
    : [{ align, runs: [{ text: PAGE_MARK }] }, ...lines]
  return { ...value, text: parasText(paras), paras, pageNumber: true }
}

/** Remove Page Numbers: strip PAGE_MARK fields (legacy parts: only the first user-typed '#'), keeping literal '#' text and rich formatting.
 *  Layout-table rows (`cells`) pass through untouched: they are display-only and saving keeps
 *  the part's original w:tbl bytes, so a table-held PAGE field cannot be removed. */
export function hfWithoutPageMarks(value: HeaderFooter): HeaderFooter {
  let legacyHash = hfUsesLegacyHash(value)
  const strip = (t: string) => {
    const out = t.replaceAll(PAGE_MARK, '')
    if (legacyHash && out.includes('#')) {
      legacyHash = false
      return out.replace('#', '')
    }
    return out
  }
  if (!value.paras?.length) return { ...value, text: strip(value.text), pageNumber: false }
  const paras = value.paras.flatMap((p) => {
    if (p.cells) return [p]
    // a run without text holds a picture
    const runs = p.runs.flatMap((r) => {
      const text = strip(r.text)
      return text || !r.text ? [{ ...r, text }] : []
    })
    // a line of the number alone goes with it, but not one that holds a picture or fills a box
    const alone = p.runs.length && !runs.length && !p.anchors && p.txbxIndex === undefined
    return alone ? [] : [{ ...p, runs }]
  })
  if (!paras.length) return { ...value, text: '', paras: undefined, pageNumber: false }
  return { ...value, text: parasText(paras), paras, pageNumber: false }
}

export function hfHasVisibleContent(
  value: HeaderFooter | null | undefined,
  images?: HfImage[],
): boolean {
  if (images?.length) return true
  if (!value) return false
  return Boolean(
    value.text ||
    value.pageNumber ||
    value.paras?.some((p) => p.runs.length > 0 || p.anchors?.length || p.cells?.length),
  )
}

/**
 * Rendered strip heights keyed by content signature (pagination recomputes per
 * page). Least-recently-used eviction: a document with hundreds of sections
 * carries one distinct strip per section, and clearing the whole map once it
 * filled up made every pass re-probe every strip (a forced layout each).
 */
const HF_HEIGHT_CACHE_MAX = 2000
const hfHeightCache = new Map<string, number>()
// strips probed before an @font-face finished loading wrapped in the fallback
// face (prod-sas 047: a footer measured two lines, one once its font arrived)
let hfProbeFontEpoch = 0
export function bumpHfProbeFontEpoch(): void {
  hfProbeFontEpoch++
}

function hfProbeHost(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null
  let host = document.getElementById('hf-strip-probe')
  if (!host) {
    host = document.createElement('div')
    host.id = 'hf-strip-probe'
    // .doc-page: the probe inherits the same document-default font/line-height
    // CSS the real gap strips get inside the editor root
    host.className = 'doc-page'
    // layout containment: the probe swaps its children per measure, and the
    // forced layout that reads them back must not re-lay out the document
    host.style.cssText =
      'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;contain:layout style'
    // editor-chrome floors (dashed separator, clickable-strip min-height) are
    // not Word geometry: with them the measure over-reserves ~1 line per strip
    // paragraph, costing body lines on every page of every footered document.
    // In document.head because the probe host replaces its children per measure
    const neutralize = document.createElement('style')
    neutralize.textContent =
      '#hf-strip-probe .page-hf { padding: 0; border: none; }' +
      '#hf-strip-probe .page-hf-para { min-height: 0; }' +
      // floating-box content draws at its anchor, not in the strip flow
      '#hf-strip-probe .page-hf-box-anchored { display: none; }'
    document.head.appendChild(neutralize)
    document.body.appendChild(host)
  }
  return host
}

/** the mounted doc-scoped stylesheets (`<style data-doc-css>`, rendered by App) */
function mountedDocCssStyles(): HTMLStyleElement[] {
  // a tag-name collection is served from the DOM's cache; an attribute
  // selector walks every node (a third of a pass on a 300k-node document)
  const out: HTMLStyleElement[] = []
  for (const style of document.getElementsByTagName('style')) {
    if (style.hasAttribute('data-doc-css')) out.push(style)
  }
  return out
}

/**
 * djb2 over the mounted doc-scoped stylesheets, memoized per style element.
 * A pagination pass asks for the signature once per section strip (hundreds
 * of times on a long document) while the stylesheets never change in between:
 * re-joining megabytes of CSS on every call was most of a pass on large files.
 * An unchanged text node hands back the same string, so the per-element
 * comparison is a pointer check on the hot path.
 */
let mountedCssMemo: { parts: string[]; hash: string } | null = null
function mountedDocCssSig(): string {
  const styles = mountedDocCssStyles()
  const memo = mountedCssMemo
  if (memo && memo.parts.length === styles.length) {
    let same = true
    for (let i = 0; i < styles.length; i++) {
      if ((styles[i].textContent ?? '') !== memo.parts[i]) {
        same = false
        break
      }
    }
    if (same) return memo.hash
  }
  const parts = Array.from(styles, (s) => s.textContent ?? '')
  const text = parts.join('\0')
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  const hash = `${text.length}:${h}`
  mountedCssMemo = { parts, hash }
  return hash
}

/**
 * Reserved height (px) of a header/footer strip for body push-down. The
 * line-box estimate decides alone outside a DOM (tests); in the renderer the
 * strip is laid out in a hidden .doc-page probe — the same makeGapHfEl markup
 * and CSS the canvas draws — and that measure decides: real wraps, borders and
 * line heights, in both directions (the estimate's width model wrapped a line
 * Word keeps whole on SAS-2 sample 017 and reserved a body line per page).
 * Only floating-image reservations are estimate-only and floor the DOM value.
 * The probe measures under whatever
 * doc styles are mounted right now and the cache keys on their content, so a
 * value computed before a new document's CSS commits is re-measured on the
 * caller's post-commit pass (App's hfMeasureEpoch) instead of going stale.
 */
export function hfReservedHeightPx(
  kind: 'header' | 'footer',
  value: HeaderFooter | null,
  contentWidthPx: number,
  images?: HfImage[] | null,
  geom?: { marginTopPx: number; headerDistPx: number },
): number {
  const est = estimateHfHeight(value, contentWidthPx, images, geom)
  const inline = (images ?? []).filter((img) => !img.floating)
  // blank paragraphs hold their line and spacing like any other strip paragraph
  // (Word probes 2026-09-06/17): the rendered strip decides for them too
  const blankParas = !!value?.paras?.some((p) => !p.boxAnchored && !p.cells)
  if ((!hfHasVisibleContent(value, inline) && !blankParas) || contentWidthPx <= 0) return est
  if (typeof document === 'undefined' || !document.body) return est
  // cell-run images can carry megabytes of base64: key on the dataUrl length only
  const noDataUrl = (k: string, v: unknown) => (k === 'dataUrl' ? String(v).length : v)
  const key =
    `${kind}|${Math.round(contentWidthPx)}|${mountedDocCssSig()}|${hfProbeFontEpoch}|` +
    `${JSON.stringify(value, noDataUrl)}|` +
    inline.map((im) => `${im.widthPx ?? ''}x${im.heightPx ?? ''}:${im.dataUrl.length}`).join(',')
  let dom = hfHeightCache.get(key)
  if (dom !== undefined) {
    // re-insert: Map iteration order is insertion order, so the oldest entry is first
    hfHeightCache.delete(key)
    hfHeightCache.set(key, dom)
  } else {
    const host = hfProbeHost()
    if (!host) return est
    const el = makeGapHfEl({
      kind,
      value: value ?? { text: '' },
      images: inline,
      pageNo: 88,
      pageTotal: 88,
    })
    el.style.position = 'static'
    el.style.left = 'auto'
    el.style.transform = 'none'
    el.style.width = `${contentWidthPx}px`
    // an empty paragraph still occupies its line in Word; with the chrome
    // min-height neutralized it needs a real line box to measure that
    for (const p of el.querySelectorAll('.page-hf-para')) {
      if (!(p.textContent ?? '').length && p.childElementCount === 0) {
        p.appendChild(document.createTextNode('\u200b'))
      }
    }
    host.replaceChildren(el)
    const box = el.getBoundingClientRect()
    dom = box.height
    // a header's wrapped floating picture of a picture line pushes the body below its bottom, as
    // the part's own do (estimateHfHeight), from where it is drawn off its paragraph
    if (kind === 'header')
      for (const pic of el.querySelectorAll('.page-hf-pushes'))
        dom = Math.max(dom, pic.getBoundingClientRect().bottom - box.top)
    host.replaceChildren()
    if (hfHeightCache.size >= HF_HEIGHT_CACHE_MAX) {
      const oldest = hfHeightCache.keys().next().value
      if (oldest !== undefined) hfHeightCache.delete(oldest)
    }
    hfHeightCache.set(key, dom)
  }
  if (dom <= 0) return est
  return Math.max(dom, estimateHfHeight(null, contentWidthPx, images, geom))
}
