// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Run } from '@gladoffice/docx-engine'
import { hexColor } from './text-color'

export type InlineRule = NonNullable<NonNullable<Run['image']>['rule']>

export const INLINE_RULE_CLASS = 'doc-inline-rule'

/** inline declarations of a VML horizontal rule run: document stroke color/size
 *  (not chrome) and the run's own font size, which sets the rule line's height */
export function inlineRuleDecls(rule: InlineRule): string[] {
  return [
    rule.colorHex ? `--doc-rule-color:#${rule.colorHex}` : '',
    rule.thicknessPx ? `--doc-rule-h:${rule.thicknessPx}px` : '',
    rule.sizeHalfPoints ? `font-size:${rule.sizeHalfPoints / 2}pt` : '',
    rule.widthPx ? `width:${rule.widthPx}px;max-width:100%` : '',
    rule.widthPx && rule.align ? 'margin-left:auto' : '',
    rule.widthPx && rule.align === 'center' ? 'margin-right:auto' : '',
  ].filter(Boolean)
}

/** the same declarations as a React style object */
export function inlineRuleStyle(rule: InlineRule): Record<string, string> {
  const out: Record<string, string> = {}
  if (rule.colorHex) out['--doc-rule-color'] = `#${rule.colorHex}`
  if (rule.thicknessPx) out['--doc-rule-h'] = `${rule.thicknessPx}px`
  if (rule.sizeHalfPoints) out.fontSize = `${rule.sizeHalfPoints / 2}pt`
  if (rule.widthPx) {
    out.width = `${rule.widthPx}px`
    out.maxWidth = '100%'
    if (rule.align) out.marginLeft = 'auto'
    if (rule.align === 'center') out.marginRight = 'auto'
  }
  return out
}

/** A pasted rule's properties, typed: the colour only as six hex digits, sizes only as
 *  positive finite numbers (they reach inline styles), null when the payload is no object. */
function pastedRule(value: unknown): InlineRule | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const size = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null)
  const rule: InlineRule = {}
  const colorHex = hexColor(v.colorHex)
  if (colorHex) rule.colorHex = colorHex
  for (const key of ['thicknessPx', 'sizeHalfPoints', 'widthPx'] as const) {
    const n = size(v[key])
    if (n !== null) rule[key] = n
  }
  if (v.align === 'center' || v.align === 'right') rule.align = v.align
  return rule
}

/** points (two decimals) for a pixel size, kept within [min, max] */
const ptOf = (px: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(px * 75) / 100))

/** The run content of a VML horizontal rule, built from its typed properties only: the
 *  inverse of the engine's vmlHrRule (width:0 = full column width; Word's 1.5pt grey
 *  rule when unset). The VML namespaces are declared on the element, so the fragment
 *  is valid whatever the document root declares. */
export function inlineRuleXml(rule: InlineRule): string {
  const height = ptOf(rule.thicknessPx ?? 2, 0.75, 750)
  const width = rule.widthPx ? `${ptOf(rule.widthPx, 0.75, 15000)}pt` : '0'
  const align = rule.widthPx && rule.align ? ` o:hralign="${rule.align}"` : ''
  const fill = hexColor(rule.colorHex) ?? 'A0A0A0'
  return (
    '<w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml" ' +
    'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    `style="width:${width};height:${height}pt"${align} o:hrstd="t" o:hr="t" ` +
    `fillcolor="#${fill}" stroked="f"/></w:pict>`
  )
}

/** Rule attrs restored from a pasted rule span. Only the typed properties are read;
 *  the run XML is rebuilt from them and never taken from the clipboard (a crafted
 *  data-xml would save verbatim into document.xml). */
export function parseInlineRuleEl(el: HTMLElement): Record<string, unknown> | false {
  const raw = el.getAttribute('data-inline-rule')
  if (!raw) return false
  try {
    const rule = pastedRule(JSON.parse(raw))
    if (!rule) return false
    const sz = rule.sizeHalfPoints
      ? Math.min(3276, Math.max(2, Math.round(rule.sizeHalfPoints)))
      : 0
    return {
      dataUrl: '',
      xml: inlineRuleXml(rule),
      rule,
      leadRule: el.hasAttribute('data-lead-rule'),
      // the run's size sets the rule line's height once saved and reopened
      ...(sz ? { rawRPr: `<w:rPr><w:sz w:val="${sz}"/></w:rPr>` } : {}),
    }
  } catch {
    return false
  }
}
