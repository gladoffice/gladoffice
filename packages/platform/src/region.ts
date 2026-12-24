// SPDX-License-Identifier: Apache-2.0
// The viewer's Region: date and number formats and the default paper (docs/spec/shell.md,
// Settings › Region). Region names come from Intl, so no list of them is translated here. The
// Settings dialog's list and choice are in region-settings.ts, out of the editors' first open.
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

/** the region of a language's own country, whatever region the tag names (`de` → DE) */
function likelyRegion(tag: string): string | undefined {
  try {
    const { language, script } = new Intl.Locale(tag)
    return new Intl.Locale(script ? `${language}-${script}` : language).maximize().region
  } catch {
    return undefined
  }
}

/** The region when none is chosen: the system's, the browser's first language's, the interface's. */
export function defaultRegion(): string {
  const system = shellMark('systemRegion') ?? readLocalPref(SYSTEM_REGION_KEY)
  if (isRegion(system)) return system
  const [listed, ...later] = globalThis.navigator?.languages ?? []
  const first = listed || globalThis.document?.documentElement.lang || 'en'
  // many read English far from its countries, so a bare `en` leaves it to the later languages;
  // Firefox lists `de, en-US, en`, where `de` decides
  const likely = /^en\b/i.test(first) ? undefined : likelyRegion(first)
  return [namedRegion(first), likely, ...later.map(namedRegion)].find(isRegion) ?? 'US'
}

/** a worker has no page to mark: the Region its page hands over with a job */
const workerMarks: DOMStringMap = {}

/**
 * What the shell knows for the visit, marked on its root (`data-region`, `data-system-region`)
 * so editors in its same-origin frames read it too, as motion-level does: a choice storage
 * refused and the system's region.
 */
function shellMark(name: 'region' | 'systemRegion'): string | undefined {
  try {
    const { document } = globalThis.top ?? globalThis
    const mark = (document ? document.documentElement.dataset : workerMarks)?.[name]
    return isRegion(mark) ? mark : undefined
  } catch {
    return undefined
  }
}

export function setRegionMark(name: 'region' | 'systemRegion', code: string | undefined): void {
  const marks = globalThis.document?.documentElement.dataset ?? workerMarks
  if (code) marks[name] = code
  else delete marks[name]
}

/** The region in use: the chosen one (a choice storage refused first), else the default. */
export function region(): string {
  const stored = readLocalPref(REGION_KEY)
  return shellMark('region') ?? (isRegion(stored) ? stored : defaultRegion())
}

/** A region's locale, its main language there: `DE` → `de-DE`. */
export const regionLocale = (code = region()): string =>
  `${new Intl.Locale(`und-${code}`).maximize().language}-${code}`

/**
 * The parts of a date a document or an export shows, in the document's language or, without
 * one, the Region's: never the computer's own format, always the Gregorian calendar and Latin
 * digits (docs/spec/shell.md, Region).
 */
export function writtenDateParts(
  date: Date,
  options: Intl.DateTimeFormatOptions = {},
  lang?: string,
): Intl.DateTimeFormatPart[] {
  const parts = (locale: string) =>
    new Intl.DateTimeFormat(locale, {
      ...options,
      calendar: 'gregory',
      numberingSystem: 'latn',
    }).formatToParts(date)
  try {
    return parts(lang || regionLocale())
  } catch {
    // a file may name a language Intl refuses (`x-none`)
    return parts(regionLocale())
  }
}

/** Such a date as text, with plain spaces: fonts lack the narrow one Intl puts before AM. */
export const writtenDate = (...args: Parameters<typeof writtenDateParts>): string =>
  writtenDateParts(...args)
    .map((part) => part.value)
    .join('')
    .replace(/\u202f/g, ' ')

/** Keeps the operating system's regional format (the desktop app's `system_region`). */
export function learnSystemRegion(locale: string | null | undefined): void {
  const code = namedRegion(locale)
  setRegionMark('systemRegion', isRegion(code) ? code : undefined)
  if (isRegion(code)) writeLocalPref(SYSTEM_REGION_KEY, code)
  else removeLocalPref(SYSTEM_REGION_KEY)
}

/** the region's default paper */
export const paperForRegion = (code: string): 'A4' | 'Letter' =>
  LETTER_REGIONS.has(code) ? 'Letter' : 'A4'
