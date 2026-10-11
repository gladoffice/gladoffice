// SPDX-License-Identifier: Apache-2.0
// The deck's theme (docs/spec/editors.md, Themes): the slide master's colour scheme and
// Latin heading and body fonts, read into `doc.theme` and written back.
import type { DocTheme } from '@gladoffice/artboard/model'
import { parseTheme, patchThemeXml, unescapeXml, type OpenedPptx } from '@gladoffice/pptx-engine'

const SLOTS = [
  'dk1',
  'lt1',
  'dk2',
  'lt2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
] as const

const decode = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '')

/** the theme parts the slide masters use (theme1 when the relationships say nothing) */
export function masterThemeParts(entries: Map<string, Uint8Array>): string[] {
  const parts = new Set<string>()
  for (const [path, bytes] of entries) {
    if (!/^ppt\/slideMasters\/_rels\/slideMaster\d+\.xml\.rels$/.test(path)) continue
    const target = /Target="\.\.\/theme\/(theme\d+\.xml)"/.exec(decode(bytes))?.[1]
    if (target && entries.has(`ppt/theme/${target}`)) parts.add(`ppt/theme/${target}`)
  }
  if (!parts.size && entries.has('ppt/theme/theme1.xml')) parts.add('ppt/theme/theme1.xml')
  return [...parts].sort()
}

/** the first slide master's theme, when it names every colour */
export function readTheme(entries: Map<string, Uint8Array>): DocTheme | undefined {
  const part = masterThemeParts(entries)[0]
  const xml = part ? decode(entries.get(part)) : ''
  if (!xml) return undefined
  const theme = parseTheme(xml)
  const colors = {} as DocTheme['colors']
  for (const slot of SLOTS) {
    const c = theme.colors[slot]
    if (!c || !/^#?[0-9a-f]{6}/i.test(c)) return undefined
    colors[slot] = `#${c.replace(/^#/, '').slice(0, 6).toLowerCase()}`
  }
  const raw = /<a:clrScheme name="([^"]*)"/.exec(xml)?.[1]
  // the writer escapes it again
  const name = raw && unescapeXml(raw)
  return {
    ...(name ? { name } : {}),
    colors,
    fonts: { major: theme.majorFont ?? 'Calibri Light', minor: theme.minorFont ?? 'Calibri' },
  }
}

/** Write the theme into the masters' theme parts (East Asian and other fonts stay). */
export function writeTheme(opened: OpenedPptx, theme: DocTheme): void {
  const entries = opened.archive.entries
  for (const part of masterThemeParts(entries)) {
    const xml = decode(entries.get(part))
    const next = patchThemeXml(xml, {
      name: theme.name ?? 'Custom',
      colors: theme.colors,
      majorFont: theme.fonts.major,
      minorFont: theme.fonts.minor,
    })
    if (next !== xml) entries.set(part, new TextEncoder().encode(next))
  }
}
