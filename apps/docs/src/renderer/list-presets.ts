// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * List galleries and dialogs share these level presets: the bullet and numbering
 * libraries (the multilevel one loads on use, multilevel-library.ts), samples, the recently
 * used presets (localStorage) and the "lists in this document" scan.
 */
import { formatNumber, type CustomNumberingLevel, type NumberingDef } from '@gladoffice/docx-engine'
import { customLevelFromNumberingLevel } from '@gladoffice/docx-engine'
import { writeLocalPref } from '@gladoffice/platform/local-pref'

/** Bullet library: the chosen symbol lands on the caret's level (`extraLevel`); the other levels rotate through ○/■ */
export function bulletPresetLevels(
  glyph: string,
  extra: Partial<CustomNumberingLevel> = {},
  extraLevel = 0,
): CustomNumberingLevel[] {
  const rotation = [glyph, '○', '■']
  return Array.from({ length: 9 }, (_, i) => ({
    numFmt: 'bullet',
    lvlText: rotation[(((i - extraLevel) % 3) + 3) % 3],
    indentLeft: 720 * (i + 1),
    hanging: 360,
    ...(i === extraLevel ? extra : {}),
  }))
}

/** Numbering library: the same format continues per level (%1 in the pattern becomes each level's counter); the extras land on the caret's level */
export function numberPresetLevels(
  numFmt: string,
  pattern: string,
  extra: Partial<CustomNumberingLevel> = {},
  extraLevel = 0,
): CustomNumberingLevel[] {
  return Array.from({ length: 9 }, (_, i) => ({
    numFmt,
    lvlText: pattern.replace('%1', `%${i + 1}`),
    indentLeft: 720 * (i + 1),
    hanging: 360,
    ...(i === extraLevel ? extra : {}),
  }))
}

export const BULLET_LIBRARY = ['•', '○', '■', '◆', '➢', '✦']

export const NUMBER_LIBRARY: Array<{ numFmt: string; pattern: string }> = [
  { numFmt: 'decimal', pattern: '%1.' },
  { numFmt: 'decimal', pattern: '%1)' },
  { numFmt: 'upperRoman', pattern: '%1.' },
  { numFmt: 'upperLetter', pattern: '%1.' },
  { numFmt: 'lowerLetter', pattern: '%1)' },
  { numFmt: 'lowerRoman', pattern: '%1.' },
  { numFmt: 'chineseCountingThousand', pattern: '%1、' },
  { numFmt: 'decimalEnclosedCircle', pattern: '%1' },
]

/** "1, 2, 3, ..." style sample of a number format */
export function numFmtSample(numFmt: string): string {
  if (numFmt === 'bullet') return '● ○ ■'
  if (numFmt === 'none') return '(none)'
  return `${[1, 2, 3].map((v) => formatNumber(v, numFmt)).join(', ')}, ...`
}

/** The level's number text when every level counter is 1 (gallery/dialog preview) */
export function previewLevelText(levels: CustomNumberingLevel[], ilvl: number): string {
  const l = levels[ilvl]
  if (!l) return ''
  if (l.numFmt === 'bullet') return l.lvlText
  return l.lvlText.replace(/%(\d)/g, (_, n: string) =>
    formatNumber(
      levels[Number(n) - 1]?.start ?? 1,
      l.isLgl ? 'decimal' : (levels[Number(n) - 1]?.numFmt ?? 'decimal'),
    ),
  )
}

export type ListPresetKind = 'bullets' | 'numbers' | 'multi'

const RECENT_KEY: Record<ListPresetKind, string> = {
  bullets: 'gladoffice.docs.listRecent:bullets',
  numbers: 'gladoffice.docs.listRecent:numbers',
  multi: 'gladoffice.docs.listRecent:multi',
}
const RECENT_MAX = 6

export function recentListPresets(kind: ListPresetKind): CustomNumberingLevel[][] {
  try {
    const raw = localStorage.getItem(RECENT_KEY[kind])
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed)
      ? parsed.filter((p): p is CustomNumberingLevel[] => Array.isArray(p) && p.length > 0)
      : []
  } catch {
    return []
  }
}

function presetKey(levels: CustomNumberingLevel[]): string {
  return levels
    .slice(0, 3)
    .map((l) => `${l.numFmt}|${l.lvlText}|${l.picBulletId ?? ''}|${l.font ?? ''}`)
    .join('/')
}

export function rememberListPreset(kind: ListPresetKind, levels: CustomNumberingLevel[]): void {
  const key = presetKey(levels)
  const next = [levels, ...recentListPresets(kind).filter((p) => presetKey(p) !== key)].slice(
    0,
    RECENT_MAX,
  )
  // storage full or disabled: the gallery just shows no recents
  writeLocalPref(RECENT_KEY[kind], JSON.stringify(next))
}

/** Distinct list formats the document already uses, for the "Document …" gallery sections */
export function documentListPresets(
  defs: Iterable<NumberingDef>,
): Record<ListPresetKind, CustomNumberingLevel[][]> {
  const out: Record<ListPresetKind, CustomNumberingLevel[][]> = {
    bullets: [],
    numbers: [],
    multi: [],
  }
  const seen: Record<ListPresetKind, Set<string>> = {
    bullets: new Set(),
    numbers: new Set(),
    multi: new Set(),
  }
  for (const def of defs) {
    const ilvls = Object.keys(def.levels)
      .map(Number)
      .sort((a, b) => a - b)
    if (ilvls.length === 0) continue
    const levels = ilvls.map((i) => {
      const l = customLevelFromNumberingLevel(def.levels[i])
      // a picture bullet's image is only display data; the preset keeps the id
      return l
    })
    const first = levels[0]
    const kind: ListPresetKind =
      first.numFmt === 'bullet'
        ? 'bullets'
        : levels.slice(1, 3).some((l) => /%[2-9]/.test(l.lvlText) && /%1/.test(l.lvlText))
          ? 'multi'
          : 'numbers'
    const key = presetKey(levels)
    if (seen[kind].has(key)) continue
    seen[kind].add(key)
    out[kind].push(levels)
  }
  return out
}
