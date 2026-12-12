// SPDX-License-Identifier: Apache-2.0
// The CJK and Arabic fallbacks of the CLI's office page (docs/spec/docs-pdf-export.md):
// office-page.mjs points their @font-face rules at a GladOffice family's face list; the
// page turns each into a rule per slice of that family.
import { intersectRanges } from '@gladoffice/fonts'
import type { HostedFaces } from '@gladoffice/fonts/hosted'

const FACE_LIST = /url\("?\/fonts\/([\w-]+)\/faces\.json"?\)/

/**
 * One rule per upright slice of `slug`, keeping the rule's own descriptors and its
 * unicode-range: the CJK-only view must not draw Latin quotes in Noto Sans SC.
 */
export function scriptFaceRules(cssText: string, slug: string, list: HostedFaces): string[] {
  const own = /unicode-range:\s*([^;}]*)/.exec(cssText)?.[1]?.trim()
  const body = cssText.replace(/\s*unicode-range:[^;}]*;?/, '').replace(/;?\s*\}\s*$/, '')
  const rules: string[] = []
  for (const face of list.faces) {
    if (face.italic) continue
    const slice = face.r === undefined ? own : list.ranges[face.r]
    const range = own && slice ? intersectRanges(own, slice) : slice
    if (slice && !range) continue
    const src = `src: url("/fonts/${slug}/${face.file}") format("woff2")`
    rules.push(`${body.replace(/src:[^;}]*/, src)}${range ? `; unicode-range: ${range}` : ''}; }`)
  }
  return rules
}

/**
 * Replaces every face-list rule of the page's stylesheets. A list that does not load (no
 * GladOffice fonts beside the CLI) leaves its rule, which fails as it always did.
 */
export async function hostedScriptFaces(doc: Document = document): Promise<void> {
  const found: { sheet: CSSStyleSheet; rule: CSSFontFaceRule; slug: string }[] = []
  for (const sheet of doc.styleSheets)
    for (const rule of sheet.cssRules) {
      const slug = rule instanceof CSSFontFaceRule ? FACE_LIST.exec(rule.cssText)?.[1] : undefined
      if (slug) found.push({ sheet, rule: rule as CSSFontFaceRule, slug })
    }
  const lists = new Map<string, Promise<HostedFaces | null>>()
  const css: string[] = []
  for (const { sheet, rule, slug } of found) {
    let list = lists.get(slug)
    if (!list) {
      list = fetch(`/fonts/${slug}/faces.json`)
        .then((response) => (response.ok ? (response.json() as Promise<HostedFaces>) : null))
        .catch(() => null)
      lists.set(slug, list)
    }
    const faces = await list
    if (!faces) continue
    css.push(...scriptFaceRules(rule.cssText, slug, faces))
    sheet.deleteRule([...sheet.cssRules].indexOf(rule))
  }
  if (css.length)
    doc.head.append(Object.assign(doc.createElement('style'), { textContent: css.join('\n') }))
}
