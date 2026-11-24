// SPDX-License-Identifier: Apache-2.0
import { FONT_CATEGORIES, SCRIPT_FILTERS } from './catalog'
import { CJK_STYLE_LABELS } from './cjkStyles'
import { HOSTED } from './hosted'
import { METRIC_FACES, OFFICE_FAMILIES } from './metric-compatible'

/**
 * The rows of the shared font picker (docs/spec/fonts.md, Two groups): "On this device",
 * "GladOffice fonts" (starting with the Office families drawn with metric-compatible
 * faces), then the document's other fonts under "In this document".
 */

export type FontGroup = 'device' | 'gladoffice' | 'document'

export type PickerRow =
  | { kind: 'group'; group: FontGroup }
  /** `face`: the metric-compatible face that draws this Office family (GladOffice fonts) */
  | { kind: 'font'; group: FontGroup; family: string; face?: string }
  /** "Show all fonts on this device": asks for Local Font Access */
  | { kind: 'list-all' }

/** The English source of every string the picker shows (hosts translate them). */
export const FONT_PICKER_STRINGS = [
  'On this device',
  'GladOffice fonts',
  'In this document',
  'Show all fonts on this device',
  'Not available on this device',
  'Search {count} fonts…',
  'No fonts match',
  'Font family',
  'Filter by script',
  ...FONT_CATEGORIES.map((c) => c.label),
  ...SCRIPT_FILTERS.map((s) => s.label),
  ...Object.values(CJK_STYLE_LABELS),
] as const

export const GROUP_LABELS: Record<FontGroup, string> = {
  device: 'On this device',
  gladoffice: 'GladOffice fonts',
  document: 'In this document',
}

/** CSS generic families: never listed as a document's font */
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'])

/** Whether `family` is a CSS generic family (serif, sans-serif, monospace…). */
export const isGenericFamily = (family: string): boolean => GENERIC.has(family.toLowerCase())

export interface PickerInput {
  /** search text; matches every group */
  query: string
  /** installed families found by the probe, in the probe's order */
  probed: readonly string[]
  /** every installed family, once the user granted Local Font Access (else empty) */
  listed: readonly string[]
  /** whether this browser can list every installed font */
  canListAll: boolean
  /** the GladOffice families to show, in order (already searched and filtered) */
  gladoffice: readonly string[]
  /** a Design filter (category, script, CJK style) is on: device fonts have no such data */
  filtering: boolean
  /** the fonts the open document names, and the current one */
  documentFamilies: readonly string[]
}

export function pickerRows(input: PickerInput): PickerRow[] {
  const q = input.query.trim().toLowerCase()
  const matches = (family: string) => !q || family.toLowerCase().includes(q)
  const seen = new Set<string>()
  const take = (family: string) => {
    const key = family.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }
  const rows: PickerRow[] = []
  const group = (
    name: FontGroup,
    families: string[],
    first: PickerRow[] = [],
    extra: PickerRow[] = [],
  ) => {
    if (!families.length && !first.length && !extra.length) return
    rows.push({ kind: 'group', group: name })
    rows.push(...first)
    for (const family of families) rows.push({ kind: 'font', group: name, family })
    rows.push(...extra)
  }
  // a GladOffice family draws in its GladOffice face wherever it is installed too
  for (const family of Object.keys(HOSTED)) seen.add(family.toLowerCase())
  const named = new Set(input.documentFamilies.map((f) => f.toLowerCase()))
  // the metric-compatible faces are offered only through their Office names
  const offered = (f: string) => !METRIC_FACES.has(f.toLowerCase()) || named.has(f.toLowerCase())
  const device = input.filtering
    ? []
    : [...input.probed, ...input.listed].filter((f) => offered(f) && take(f) && matches(f))
  const listAll: PickerRow[] =
    input.canListAll && !input.listed.length && !input.filtering ? [{ kind: 'list-all' }] : []
  group('device', device, [], listAll)
  // the Office families the device lacks, drawn with their faces; an alias only when named
  const office: PickerRow[] = []
  for (const { name, face, alias } of OFFICE_FAMILIES) {
    const key = name.toLowerCase()
    if ((alias && !named.has(key)) || input.filtering || !matches(name)) continue
    if (take(name)) office.push({ kind: 'font', group: 'gladoffice', family: name, face })
  }
  // never unavailable, also while a filter hides them
  for (const { name } of OFFICE_FAMILIES) seen.add(name.toLowerCase())
  group('gladoffice', [...input.gladoffice], office)
  const document = input.documentFamilies.filter(
    (f) => f && !isGenericFamily(f) && take(f) && matches(f),
  )
  group('document', document)
  return rows
}
