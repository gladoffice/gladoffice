// SPDX-License-Identifier: Apache-2.0
// The viewer's Region: date and number formats and the default paper (docs/spec/shell.md,
// Settings › Region). Region names come from Intl, so no list of them is translated here.
import { readLocalPref, removeLocalPref, writeLocalPref } from './local-pref'

/** where the app keeps the chosen region, a two-letter code */
export const REGION_KEY = 'gladoffice.ui.region'
/** the desktop app's regional format as the operating system gave it at startup */
const SYSTEM_REGION_KEY = 'gladoffice.desktop.systemRegion'

// groupings and test codes Intl also names, which are no one's region
const NOT_REGIONS = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ'])
const LETTER_REGIONS = new Set('US CA MX PH LR MM PR CL CO VE GT CR PA DO'.split(' '))

let names: Intl.DisplayNames | undefined

/** whether Intl names this two-letter code as a region of its own */
export function isRegion(code: string | null | undefined): code is string {
  if (!code || !/^[A-Z]{2}$/.test(code) || NOT_REGIONS.has(code)) return false
  names ??= new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
  // an old code Intl still names (BU, YU) is renamed by Intl.Locale
  return !!names.of(code) && new Intl.Locale(`und-${code}`).region === code
}

/** every region Intl names, as two-letter codes */
export function regionCodes(): string[] {
  const codes: string[] = []
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      if (isRegion(code)) codes.push(code)
    }
  return codes
}

/** the region a locale names (`de-DE`, `de_DE.UTF-8`), none for a bare language */
function namedRegion(tag: string | null | undefined): string | undefined {
  // macOS writes a region chosen apart from the language as `en_US@rg=gbzzzz`
  const override = /@(?:.*;)?rg=([a-z]{2})/i.exec(tag ?? '')?.[1]
  if (override) return override.toUpperCase()
  try {
    return tag ? new Intl.Locale(tag.split(/[.@]/)[0]!.replace(/_/g, '-')).region : undefined
  } catch {
    return undefined
  }
}

/** The region when none is chosen: the system's, the browser's languages', the interface's. */
export function defaultRegion(): string {
  const tags = [
    shellMark('systemRegion') ?? readLocalPref(SYSTEM_REGION_KEY),
    ...(globalThis.navigator?.languages ?? []),
  ]
  for (const tag of tags) {
    const code = isRegion(tag) ? tag : namedRegion(tag)
    if (isRegion(code)) return code
  }
  try {
    const lang = globalThis.document?.documentElement.lang || 'en'
    const main = new Intl.Locale(lang).maximize().region
    return isRegion(main) ? main : 'US'
  } catch {
    return 'US'
  }
}

/**
 * What the shell knows for the visit, marked on its root (`data-region`, `data-system-region`)
 * so editors in its same-origin frames read it too, as motion-level does: a choice storage
 * refused and the system's region.
 */
function shellMark(name: 'region' | 'systemRegion'): string | undefined {
  try {
    const mark = (globalThis.top ?? globalThis).document?.documentElement.dataset?.[name]
    return isRegion(mark) ? mark : undefined
  } catch {
    return undefined
  }
}

function setMark(name: 'region' | 'systemRegion', code: string | undefined): void {
  const marks = globalThis.document?.documentElement.dataset
  if (!marks) return
  if (code) marks[name] = code
  else delete marks[name]
}

/** The region in use: the chosen one (a choice storage refused first), else the default. */
export function region(): string {
  const stored = readLocalPref(REGION_KEY)
  return shellMark('region') ?? (isRegion(stored) ? stored : defaultRegion())
}

/** Keeps a region choice; the default region stores nothing, so it follows the system. */
export function chooseRegion(code: string): void {
  const byDefault = code === defaultRegion()
  if (byDefault) removeLocalPref(REGION_KEY)
  else writeLocalPref(REGION_KEY, code)
  setMark('region', byDefault || readLocalPref(REGION_KEY) === code ? undefined : code)
}

/** Keeps the operating system's regional format (the desktop app's `system_region`). */
export function learnSystemRegion(locale: string | null | undefined): void {
  const code = namedRegion(locale)
  setMark('systemRegion', isRegion(code) ? code : undefined)
  if (isRegion(code)) writeLocalPref(SYSTEM_REGION_KEY, code)
  else removeLocalPref(SYSTEM_REGION_KEY)
}

/** the region's default paper */
export const paperForRegion = (code: string): 'A4' | 'Letter' =>
  LETTER_REGIONS.has(code) ? 'Letter' : 'A4'

/** Word's Size gallery, in Word's order; portrait twips */
export const PAPER_SIZES: ReadonlyArray<{ key: string; name: string; w: number; h: number }> = [
  { key: 'letter', name: 'Letter', w: 12240, h: 15840 },
  { key: 'legal', name: 'Legal', w: 12240, h: 20160 },
  { key: 'executive', name: 'Executive', w: 10440, h: 15120 },
  { key: 'a3', name: 'A3', w: 16838, h: 23811 },
  { key: 'a4', name: 'A4', w: 11906, h: 16838 },
  { key: 'a5', name: 'A5', w: 8391, h: 11906 },
  { key: 'b4', name: 'B4 (JIS)', w: 14572, h: 20639 },
  { key: 'b5', name: 'B5 (JIS)', w: 10319, h: 14572 },
  { key: 'tabloid', name: 'Tabloid', w: 15840, h: 24480 },
  { key: 'statement', name: 'Statement', w: 7920, h: 12240 },
  { key: 'env10', name: 'Envelope #10', w: 5940, h: 13680 },
  { key: 'envdl', name: 'Envelope DL', w: 6237, h: 12474 },
  { key: 'envc5', name: 'Envelope C5', w: 9185, h: 12983 },
]

/** where the app keeps the Docs default paper, a PAPER_SIZES key; unset follows the region */
export const DEFAULT_PAPER_KEY = 'gladoffice.docs.defaultPaper'

const paperOf = (key: string | null) => PAPER_SIZES.find((paper) => paper.key === key)

/** Docs' paper for a new document and a Word section without a size. */
export function defaultPaper(): (typeof PAPER_SIZES)[number] {
  return (
    paperOf(readLocalPref(DEFAULT_PAPER_KEY)) ?? paperOf(paperForRegion(region()).toLowerCase())!
  )
}

/** Keeps a default paper choice; Region default (`''`) stores nothing. */
export function chooseDefaultPaper(key: string): void {
  if (paperOf(key)) writeLocalPref(DEFAULT_PAPER_KEY, key)
  else removeLocalPref(DEFAULT_PAPER_KEY)
}
