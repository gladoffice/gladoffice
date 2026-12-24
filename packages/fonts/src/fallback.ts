// SPDX-License-Identifier: Apache-2.0
import { HOSTED } from './hosted'
import { FALLBACK_ORDER, fallbacksFor, scriptRuns } from './scripts.mjs'

/**
 * Script fallback (docs/spec/fonts.md): a GladOffice family's coverage is known from its
 * catalogue tags, so text in a script it lacks draws in the GladOffice fallback for that
 * script. Other families keep the system's fallback.
 */

/** The pieces of `text` and the family each draws in, for a run set in `family`. */
export function fallbackRuns(family: string, text: string): { text: string; family: string }[] {
  const info = HOSTED[family]
  if (!info || !text) return [{ text, family }]
  return scriptRuns(info.subsets, text).map((r) => ({
    text: r.text,
    family: r.fallback ?? family,
  }))
}

/** The fallbacks `text` set in `family` needs (none for a family that is not a GladOffice font). */
export function fallbackFamilies(family: string, text: string): string[] {
  const info = HOSTED[family]
  return info ? fallbacksFor(info.subsets, text) : []
}

/** A family's name quoted for a `font-family` list. */
export const cssFamily = (family: string): string => `'${family.replaceAll("'", "\\'")}'`

/** The `font-family` list of an exported page's menu and tokens. */
export const webStack = (family: string): string => `${cssFamily(family)}, system-ui, sans-serif`

/** The CSS `font-family` list a run in `family` draws with. */
export function fontStack(family: string): string {
  const own = cssFamily(family)
  if (!HOSTED[family]) return `${own}, sans-serif`
  const rest = FALLBACK_ORDER.filter((f) => f !== family).map((f) => `'${f}'`)
  return [own, ...rest, 'sans-serif'].join(', ')
}
