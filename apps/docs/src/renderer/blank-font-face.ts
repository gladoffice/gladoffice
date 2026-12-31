// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * src of the bundled blank PUA face (fonts.css, build-hashed URL), read from the
 * loaded stylesheet so dev and packaged builds resolve the same file. The
 * typed-grid strut alias reuses this glyphless font under metric overrides.
 * Null (and re-probed) until the sheet is present (tests/jsdom stay null).
 */
let blankSrcCache: string | null = null
export function blankFontFaceSrc(): string | null {
  if (blankSrcCache != null) return blankSrcCache
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let cssRules: CSSRuleList
      try {
        cssRules = sheet.cssRules
      } catch {
        continue // cross-origin sheet
      }
      for (const rule of Array.from(cssRules)) {
        const ff = rule as CSSFontFaceRule
        if (
          rule.type === CSSRule.FONT_FACE_RULE &&
          ff.style.getPropertyValue('font-family').includes('GladOffice PUA Blank')
        ) {
          const src = ff.style.getPropertyValue('src')
          blankSrcCache = src ? absoluteCssUrls(src, sheet.href ?? document.baseURI) : null
        }
      }
    }
  } catch {
    blankSrcCache = null
  }
  if (blankSrcCache == null) {
    // jsdom drops @font-face rules from the CSSOM: scan raw <style> text
    try {
      for (const el of Array.from(document.querySelectorAll('style'))) {
        const m = /@font-face\s*{[^}]*GladOffice PUA Blank[^}]*?src:\s*([^;}]+)/.exec(
          el.textContent ?? '',
        )
        if (m) blankSrcCache = absoluteCssUrls(m[1].trim(), document.baseURI)
      }
    } catch {
      blankSrcCache = null
    }
  }
  return blankSrcCache
}

/**
 * `src` with each `url()` resolved against `base`, the stylesheet it was read from: a
 * built fonts.css links its files relative to `assets/`, and the strut rules are written
 * into an inline stylesheet that would resolve them against the page instead
 * (docs/spec/docs-layout-fields.md, East Asian line boxes).
 */
function absoluteCssUrls(src: string, base: string): string {
  return src.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, _quote, url: string) => {
    try {
      return `url(${JSON.stringify(new URL(url, base).href)})`
    } catch {
      return whole
    }
  })
}
