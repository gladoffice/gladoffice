// SPDX-License-Identifier: MIT
// Decoder for chinese-lunar-1901-2100.json (Hong Kong Observatory tables 1901-2100).

interface ChineseLunarData {
  firstYear: number
  firstNewYear: string // ISO date of the first day of the first month of firstYear
  years: string // 5 hex digits per lunar year
}

interface ChineseLunarDate {
  year: number // lunar year, named by the Gregorian year of its first day
  month: number // 1..12
  leap: boolean
  day: number // 1..30
}

interface ChineseLunarMonth {
  month: number
  leap: boolean
  start: number // days since 1970-01-01 (UTC date)
  length: 29 | 30
}

const DAY = 86400000
const MIN = Date.UTC(1901, 0, 1) / DAY
const MAX = Date.UTC(2100, 11, 31) / DAY

/** Epoch day (days since 1970-01-01) of an ISO date or of y/m/d. */
function epochDay(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d) / DAY
}

export function createChineseLunar(data: ChineseLunarData) {
  const count = data.years.length / 5
  const recs: number[] = []
  for (let i = 0; i < count; i++) recs.push(Number.parseInt(data.years.slice(i * 5, i * 5 + 5), 16))
  // lay out every month once (about 2,500 entries)
  const months: (ChineseLunarMonth & { year: number })[] = []
  const [fy, fm, fd] = data.firstNewYear.split('-').map(Number) as [number, number, number]
  let start = epochDay(fy, fm, fd)
  const newYears: number[] = []
  recs.forEach((v, i) => {
    const year = data.firstYear + i
    newYears.push(start)
    const leapMonth = v & 0xf
    for (let m = 1; m <= 12; m++) {
      const length = v & (0x10000 >> m) ? 30 : 29
      months.push({ year, month: m, leap: false, start, length })
      start += length
      if (leapMonth === m) {
        const ll = v & 0x10000 ? 30 : 29
        months.push({ year, month: m, leap: true, start, length: ll })
        start += ll
      }
    }
  })

  /** The lunar date of a Gregorian date (China time), 1901-01-01..2100-12-31; null outside. */
  function toLunar(y: number, m: number, d: number): ChineseLunarDate | null {
    const day = epochDay(y, m, d)
    if (day < MIN || day > MAX) return null
    let lo = 0
    let hi = months.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if ((months[mid] as ChineseLunarMonth).start <= day) lo = mid
      else hi = mid - 1
    }
    const mo = months[lo] as ChineseLunarMonth & { year: number }
    return { year: mo.year, month: mo.month, leap: mo.leap, day: day - mo.start + 1 }
  }

  /** The Gregorian date (ISO) of a lunar date, or null if it does not exist or is out of range. */
  function toGregorian(year: number, month: number, day: number, leap = false): string | null {
    const mo = months.find((x) => x.year === year && x.month === month && x.leap === leap)
    if (!mo || day < 1 || day > mo.length) return null
    const e = mo.start + day - 1
    if (e < MIN || e > MAX) return null
    return new Date(e * DAY).toISOString().slice(0, 10)
  }

  return { toLunar, toGregorian, months, newYears }
}
