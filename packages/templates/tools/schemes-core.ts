// SPDX-License-Identifier: MIT
/**
 * Both colour schemes written into website and app templates (docs/spec/editors.md, Light and
 * dark colours, Written out; template-semantics.md, Colour schemes): the scheme the editor's
 * export would use (the template's own `colorScheme`, else the design service's `schemeOf`)
 * with its other set's colour map (`schemeColourMap`). Pure and deterministic: the same
 * template always gives the same text.
 */
import { schemeColourMap } from '@gladoffice/artboard/utils/scheme'
import type { ArtboardDocument, ColorScheme, Template } from '@gladoffice/artboard/types'
import { schemeOf } from '@gladoffice/stylepick/engine/dark'
import { jsonSpans } from './images/shape-pictures-core.mjs'

/** the categories whose templates carry both schemes */
export const SCHEME_CATEGORIES = new Set(['website', 'mobile-app'])

/** the template's scheme with a fresh colour map */
export function storedScheme(t: Template & { colorScheme?: ColorScheme }): ColorScheme {
  const doc = t as unknown as ArtboardDocument
  const { map: _old, ...scheme } = t.colorScheme ?? schemeOf(doc)
  const map = schemeColourMap(doc, scheme)
  return {
    light: scheme.light,
    dark: scheme.dark,
    ...(scheme.shown === 'dark' ? { shown: 'dark' as const } : {}),
    ...(Object.keys(map).length ? { map } : {}),
  }
}

/** a value on one line, `{"a": 1, "b": 2}` */
const one = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? `{${Object.entries(v)
        .map(([k, x]) => `${JSON.stringify(k)}: ${one(x)}`)
        .join(', ')}}`
    : JSON.stringify(v)

/**
 * The scheme as template JSON at the root's indentation: each set on one line, the map one
 * line per element (`  "<page>": {` … `"<element>": {"fill": {…}}`).
 */
export function formatScheme(scheme: ColorScheme): string {
  const lines = ['{', `    "light": ${one(scheme.light)},`, `    "dark": ${one(scheme.dark)}`]
  if (scheme.shown) lines[lines.length - 1] += ','
  if (scheme.shown) lines.push(`    "shown": ${JSON.stringify(scheme.shown)}`)
  if (scheme.map) {
    lines[lines.length - 1] += ','
    lines.push('    "map": {')
    const pages = Object.entries(scheme.map)
    pages.forEach(([page, els], i) => {
      lines.push(`      ${JSON.stringify(page)}: {`)
      const ids = Object.entries(els)
      ids.forEach(([id, kinds], j) =>
        lines.push(`        ${JSON.stringify(id)}: ${one(kinds)}${j < ids.length - 1 ? ',' : ''}`),
      )
      lines.push(`      }${i < pages.length - 1 ? ',' : ''}`)
    })
    lines.push('    }')
  }
  lines.push('  }')
  return lines.join('\n')
}

/** the template's text with `colorScheme` set to `scheme` (every other byte kept) */
export function withScheme(text: string, scheme: ColorScheme): string {
  const root = jsonSpans(text) as {
    type: string
    entries: { key: string; kStart: number; node: { start: number; end: number } }[]
  }
  if (root.type !== 'object' || !root.entries.length) throw new Error('not a template object')
  const block = formatScheme(scheme)
  const at = root.entries.find((e) => e.key === 'colorScheme')
  if (at) return text.slice(0, at.node.start) + block + text.slice(at.node.end)
  const last = root.entries[root.entries.length - 1]!
  return `${text.slice(0, last.node.end)},\n  "colorScheme": ${block}${text.slice(last.node.end)}`
}

/** a deterministic comparison of two schemes (the stored one and a fresh one) */
export const sameScheme = (a: unknown, b: unknown): boolean => one(a) === one(b)
