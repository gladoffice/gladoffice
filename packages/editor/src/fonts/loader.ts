import type { ArtboardDocument, CanvasElement } from '../types'

/**
 * Lazy Google Fonts loading. We inject <link> tags against the CSS2 API and
 * remember what we've asked for. Weights are loaded in fixed buckets so a
 * family is fetched at most twice (regular set + full set).
 */

const requested = new Set<string>()

const WEIGHT_SET = [300, 400, 500, 600, 700, 800]

function familyParam(family: string, weights: number[], italic: boolean): string {
  const fam = family.replace(/ /g, '+')
  if (italic) {
    const tuples = [...weights.map((w) => `0,${w}`), ...weights.map((w) => `1,${w}`)].join(';')
    return `family=${fam}:ital,wght@${tuples}`
  }
  return `family=${fam}:wght@${weights.join(';')}`
}

function inject(href: string, id: string) {
  if (document.getElementById(id)) return
  const link = document.createElement('link')
  link.id = id
  link.rel = 'stylesheet'
  // Request the stylesheet with CORS. Google Fonts serves the CSS (and the
  // gstatic font files it references) with `access-control-allow-origin: *`,
  // so a CORS request still loads fine. The payoff is at export time:
  // modern-screenshot embeds webfonts by reading `document.styleSheets[].cssRules`,
  // and a stylesheet fetched without CORS is opaque — `.cssRules` throws a
  // SecurityError, the sheet is skipped, and exports silently fall back to the
  // default font. With `crossorigin` the rules are readable, so the @font-face
  // declarations get inlined (as data URLs) into the exported image/PDF.
  link.crossOrigin = 'anonymous'
  link.href = href
  document.head.appendChild(link)
}

/**
 * Ensure a family is available. `available` (from the catalog) restricts the
 * requested weights to ones the family actually has, avoiding 400 errors.
 */
export function ensureFont(
  family: string,
  available?: { weights: number[]; italic: boolean },
): void {
  if (!family || requested.has(family)) return
  requested.add(family)
  const weights = available ? WEIGHT_SET.filter((w) => available.weights.includes(w)) : [400, 700]
  const finalWeights = weights.length ? weights : (available?.weights.slice(0, 3) ?? [400])
  const italic = available?.italic ?? false
  const href = `https://fonts.googleapis.com/css2?${familyParam(family, finalWeights, italic)}&display=swap`
  inject(href, `oab-font-${family.replace(/ /g, '-')}`)
}

/** One Google Fonts stylesheet URL for several families (same weights as the editor loads). */
export function googleFontsHref(
  families: string[],
  lookup?: (family: string) => { weights: number[]; italic: boolean } | undefined,
): string | null {
  const params = [...new Set(families.filter(Boolean))].sort().map((family) => {
    const available = lookup?.(family)
    const weights = available ? WEIGHT_SET.filter((w) => available.weights.includes(w)) : [400, 700]
    const final = weights.length ? weights : (available?.weights.slice(0, 3) ?? [400])
    return familyParam(family, final, available?.italic ?? false)
  })
  return params.length ? `https://fonts.googleapis.com/css2?${params.join('&')}&display=swap` : null
}

/**
 * Tiny subset font used to preview a family name inside the font picker.
 * `extraText` adds representative glyphs to the subset (e.g. CJK samples so
 * CJK families preview with actual CJK shapes, not just their Latin name).
 */
export function ensurePreviewFont(family: string, extraText?: string): void {
  const id = `oab-font-preview-${family.replace(/ /g, '-')}`
  if (document.getElementById(id)) return
  const fam = family.replace(/ /g, '+')
  const text = encodeURIComponent(family + 'AaBbGg 0123' + (extraText ?? ''))
  inject(`https://fonts.googleapis.com/css2?family=${fam}&text=${text}&display=swap`, id)
}

/** Walk a document and request every font it uses. */
export function ensureDocumentFonts(
  doc: ArtboardDocument,
  lookup?: (family: string) => { weights: number[]; italic: boolean } | undefined,
): void {
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') ensureFont(el.fontFamily, lookup?.(el.fontFamily))
      if (el.type === 'group') visit(el.children)
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
}

/** Resolve when the browser has loaded (or failed) currently-pending fonts. */
export function fontsSettled(): Promise<unknown> {
  return document.fonts.ready.catch(() => undefined)
}
