// SPDX-License-Identifier: Apache-2.0
// Times files keep as the writer's clock showed them, without a time zone: Word's `w:date`,
// a ZIP entry's date, a calendar event without a zone.

/** the computer's own clock at `date`, with no zone: `2026-12-24T09:34:05` */
export const wallTime = (date: Date): string =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)

/** now as Word writes `w:date`: the writer's clock, although it ends in `Z` */
export const wordNow = (): string => wordTimes().date

/** now as Word writes a comment's: that clock time, and the true time beside it */
export const wordTimes = (): { date: string; dateUtc: string } => {
  const now = new Date()
  return { date: `${wallTime(now)}Z`, dateUtc: `${now.toISOString().slice(0, 19)}Z` }
}

/** the moment of a `w:date`: the true one (`dateUtc`) where Word wrote it, else that clock time */
export const wordDate = (date: string, dateUtc?: string): Date =>
  new Date(dateUtc ?? date.replace(/Z$/, ''))
