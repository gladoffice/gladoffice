// SPDX-License-Identifier: MIT
// Decoder for hijri-umalqura-1356-1500.json (official Umm al-Qura calendar, KACST).

interface HijriData {
  firstYear: number
  firstDay: string // ISO date of 1 Muharram of firstYear
  years: string // 3 hex digits per Hijri year; bit 11 = Muharram .. bit 0 = Dhu al-Hijjah, 1 = 30 days
}

interface HijriDate {
  year: number
  month: number // 1..12
  day: number // 1..30
}

const DAY = 86400000

export function createHijri(data: HijriData) {
  const starts: number[] = [] // epoch day of each month start, plus the end sentinel
  const [fy, fm, fd] = data.firstDay.split('-').map(Number) as [number, number, number]
  let e = Date.UTC(fy, fm - 1, fd) / DAY
  const count = data.years.length / 3
  for (let i = 0; i < count; i++) {
    const v = Number.parseInt(data.years.slice(i * 3, i * 3 + 3), 16)
    for (let m = 0; m < 12; m++) {
      starts.push(e)
      e += v & (1 << (11 - m)) ? 30 : 29
    }
  }
  starts.push(e)
  const lastYear = data.firstYear + count - 1

  /** Hijri date of a Gregorian date (the daytime date; the Hijri day begins at the
   *  preceding sunset). Null outside the table. */
  function toHijri(y: number, m: number, d: number): HijriDate | null {
    const day = Date.UTC(y, m - 1, d) / DAY
    if (day < (starts[0] as number) || day >= (starts[starts.length - 1] as number)) return null
    let lo = 0
    let hi = starts.length - 2
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if ((starts[mid] as number) <= day) lo = mid
      else hi = mid - 1
    }
    return {
      year: data.firstYear + Math.floor(lo / 12),
      month: (lo % 12) + 1,
      day: day - (starts[lo] as number) + 1,
    }
  }

  /** Gregorian ISO date of a Hijri date, or null if out of range / day 30 of a 29-day month. */
  function toGregorian(year: number, month: number, day: number): string | null {
    if (year < data.firstYear || year > lastYear || month < 1 || month > 12) return null
    const i = (year - data.firstYear) * 12 + month - 1
    const len = (starts[i + 1] as number) - (starts[i] as number)
    if (day < 1 || day > len) return null
    return new Date(((starts[i] as number) + day - 1) * DAY).toISOString().slice(0, 10)
  }

  return { toHijri, toGregorian }
}
