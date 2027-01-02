// SPDX-License-Identifier: MIT
/**
 * The Template library's order (docs/spec/template-semantics.md, Importance and the
 * library's order): a template's importance plus the boost of a coming occasion, computed
 * from bundled data for the user's local today and region. Nothing is sent anywhere.
 */
import calendarData from './occasion-calendar.json'
import datesData from '../occasions/calendars/occasion-dates-1901-2100.json'
import { occasionSeries, type OccasionData } from './calendars/occasion-dates'

/** the importance of a template without one */
export const DEFAULT_IMPORTANCE = 50
/** the share of the boost a regional occasion gets outside its regions */
const OUTSIDE_REGION = 0.5
/** each tier's lead window (days before the occasion) and maximum boost */
export const OCCASION_TIERS = {
  major: { lead: 42, boost: 40 },
  normal: { lead: 14, boost: 25 },
  minor: { lead: 7, boost: 12 },
} as const

/** an occasion as the ranking needs it (`occasion-calendar.json`, from occasions.json) */
interface CalendarOccasion {
  tier: keyof typeof OCCASION_TIERS
  /** 'MM-DD' of a fixed-date occasion; a movable one's dates are in the dates table */
  date?: string
  /** how many days it lasts from its date, when more than one */
  days?: number
  /** the countries that keep it, when it is regional */
  regions?: string[]
  /** region → the date series it takes there */
  regionDates?: Record<string, number>
}

const calendar = calendarData as Record<string, CalendarOccasion>
const dates = datesData as OccasionData
const DAY = 86_400_000

/** a calendar day as a whole number, for counting days between two */
const dayNumber = (year: number, month: number, date: number) =>
  Math.round(Date.UTC(year, month - 1, date) / DAY)

/** the days an occasion starts in `year`, -1 and +1 (enough for a lead window and a length) */
function starts(occasion: CalendarOccasion, id: string, year: number, region?: string): number[] {
  const out: number[] = []
  const claimed = Object.values(occasion.regionDates ?? {})
  const own = region === undefined ? undefined : occasion.regionDates?.[region]
  for (const y of [year - 1, year, year + 1]) {
    if (occasion.date) {
      const [m, d] = occasion.date.split('-').map(Number) as [number, number]
      // 29 February only in leap years
      if (new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d) out.push(dayNumber(y, m, d))
      continue
    }
    occasionSeries(dates, id, y).forEach((doy, k) => {
      if (doy === null) return
      if (own !== undefined ? k !== own : claimed.includes(k)) return
      out.push(dayNumber(y, 1, doy))
    })
  }
  return out
}

/**
 * The boost an occasion gives on the local date `today` in `region` (an ISO 3166-1 code, or
 * undefined when unknown): 0 beyond the lead window, rising as B × (1 − d/L)^1.5, B on each
 * of its days, 0 from the day after it ends.
 */
export function occasionBoost(id: string, today: Date, region?: string): number {
  const occasion = calendar[id]
  if (!occasion) return 0
  const { lead, boost } = OCCASION_TIERS[occasion.tier]
  const now = dayNumber(today.getFullYear(), today.getMonth() + 1, today.getDate())
  let best = 0
  for (const start of starts(occasion, id, today.getFullYear(), region)) {
    const d = start - now
    const value =
      d > lead ? 0 : d > 0 ? boost * (1 - d / lead) ** 1.5 : -d < (occasion.days ?? 1) ? boost : 0
    best = Math.max(best, value)
  }
  const kept = !occasion.regions || (region !== undefined && occasion.regions.includes(region))
  return kept ? best : best * OUTSIDE_REGION
}

interface Ranked {
  importance?: number
  occasions?: string[]
}

/**
 * importance (50 without one) plus the largest boost of the template's occasions; `boosts`
 * keeps each occasion's for the next template
 */
export function templateScore(
  template: Ranked,
  today: Date,
  region?: string,
  boosts = new Map<string, number>(),
): number {
  let best = 0
  for (const id of template.occasions ?? []) {
    let boost = boosts.get(id)
    if (boost === undefined) boosts.set(id, (boost = occasionBoost(id, today, region)))
    best = Math.max(best, boost)
  }
  return (template.importance ?? DEFAULT_IMPORTANCE) + best
}

/**
 * The catalogue (newest first, then by file name) by effective score, highest first; equal
 * scores keep the catalogue's order. Returns a new array.
 */
export function rankTemplates<T extends Ranked>(
  index: readonly T[],
  today: Date,
  region?: string,
): T[] {
  const boosts = new Map<string, number>()
  // Home's start ranks the whole catalogue: sorting its hundred or so scores is less work than
  // sorting its templates
  const byScore = new Map<number, T[]>()
  for (const template of index) {
    const score = templateScore(template, today, region, boosts)
    const same = byScore.get(score)
    if (same) same.push(template)
    else byScore.set(score, [template])
  }
  const ranked: T[] = []
  for (const [, same] of [...byScore].sort(([a], [b]) => b - a))
    for (const template of same) ranked.push(template)
  return ranked
}

/** the region subtag of a language tag (`en-CA` → `CA`), or undefined */
function regionOf(tag: string | undefined): string | undefined {
  if (!tag) return undefined
  try {
    return new Intl.Locale(tag).region
  } catch {
    return undefined
  }
}

/**
 * The user's region: the browser language's, else the interface language's (the page's
 * `lang`), else undefined.
 */
export function userRegion(
  browser: string | undefined = globalThis.navigator?.language,
  ui: string | undefined = globalThis.document?.documentElement?.lang,
): string | undefined {
  return regionOf(browser) ?? regionOf(ui)
}
