// SPDX-License-Identifier: MIT
// Decoder for occasion-dates-1901-2100.json.

export interface OccasionSeries {
  f: number // day-of-year of the first year that has a date
  o: number // offset added to every stored delta
  w: number // base-36 chars per year
  d: string // one w-char field per year, "_" = no date
}

export interface OccasionData {
  from: number
  to: number
  occasions: Record<string, OccasionSeries[]>
}

const cache = new WeakMap<OccasionSeries, (number | null)[]>()

/** Day-of-year per year (index 0 = data.from), null where the series has no date. */
function expand(s: OccasionSeries): (number | null)[] {
  let out = cache.get(s)
  if (out) return out
  out = []
  let prev = s.f
  for (let i = 0; i < s.d.length; i += s.w) {
    const f = s.d.slice(i, i + s.w)
    if (f.startsWith('_')) {
      out.push(null)
      continue
    }
    prev += Number.parseInt(f, 36) + s.o
    out.push(prev)
  }
  cache.set(s, out)
  return out
}

/** The day of the year (1 = 1 January) of each series of an occasion in a Gregorian year, null where a series has none. */
export function occasionSeries(data: OccasionData, id: string, year: number): (number | null)[] {
  const series = data.occasions[id]
  if (!series || year < data.from || year > data.to) return []
  return series.map((s) => expand(s)[year - data.from] ?? null)
}

/** The dates ('MM-DD') of an occasion in a Gregorian year, in series order, without duplicates; [] if none. */
export function occasionDates(data: OccasionData, id: string, year: number): string[] {
  const out: string[] = []
  for (const doy of occasionSeries(data, id, year)) {
    if (doy === null) continue
    const md = new Date(Date.UTC(year, 0, doy)).toISOString().slice(5, 10)
    if (!out.includes(md)) out.push(md)
  }
  return out
}
