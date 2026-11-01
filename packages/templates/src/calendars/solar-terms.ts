// SPDX-License-Identifier: MIT
// Decoder for solar-terms-1901-2100.json (the 24 solar terms, China Standard Time days).

export interface SolarTermsData {
  firstYear: number
  lastYear: number
  /** per term (Minor Cold first), its earliest day of the month */
  base: number[]
  /** one digit per term and year, term by term: the day of the month minus the term's base */
  days: string
}

/**
 * The solar terms of 1901-2100. Term k (0 = Minor Cold, xiaohan .. 23 = Winter Solstice, dongzhi)
 * always falls in month floor(k / 2) + 1.
 */
export function createSolarTerms(data: SolarTermsData) {
  const span = data.lastYear - data.firstYear + 1

  /** The day of the month of term k in a year, or null outside the range. */
  function termDay(year: number, k: number): number | null {
    if (year < data.firstYear || year > data.lastYear || k < 0 || k > 23) return null
    return (data.base[k] as number) + Number(data.days[k * span + year - data.firstYear])
  }

  /** The term (0..23) that falls on a Gregorian date, or -1 when none does or out of range. */
  function termOf(y: number, m: number, d: number): number {
    for (const k of [2 * m - 2, 2 * m - 1]) if (termDay(y, k) === d) return k
    return -1
  }

  return { termDay, termOf }
}
