// SPDX-License-Identifier: Apache-2.0
// A page's accent (docs/spec/knowledge-site.md, Page templates): its kind's or category's
// colour and the accessible shades made from it (format-icon.ts, kindTheme), as the CSS
// variables knowledge.css reads, in light and dark.
import { APPS, CATEGORIES, formatColor, formatFill, kindTheme } from './format-icon'

/** the neutral grounds the shades are measured against (the tokens' light and dark surface) */
const GROUNDS = { light: '#f6f7f9', dark: '#2a2a2a' }
/** the hub and the index pages: the brand's navy */
const NEUTRAL = '#0c4a6e'

function vars(k: string, k2 = k, extra = '') {
  const t = kindTheme(k, GROUNDS)
  return `--k:${k};--k2:${k2};--kf-l:${t.light.fill};--ki-l:${t.light.ink};--kf-d:${t.dark.fill}${extra}`
}

export const appTheme = (slug: string) => vars(APPS[slug]?.color ?? NEUTRAL)
export const formatTheme = (ext: string) => vars(formatColor(ext))
export const convertTheme = (from: string, to: string) =>
  vars(formatColor(from), formatColor(to), `;--from:${formatFill(from)};--to:${formatFill(to)}`)
export const neutralTheme = () => vars(NEUTRAL)
/** a kind's box in a conversion diagram (Conversion diagrams); the element has class `kind` */
export const categoryTheme = (category: string) => vars(CATEGORIES[category]?.color ?? NEUTRAL)
