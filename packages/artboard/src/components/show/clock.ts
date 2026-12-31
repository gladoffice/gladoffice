// SPDX-License-Identifier: Apache-2.0

/** the time of day, hours and minutes */
export const timeOfDay = (now: number, locale: string): string =>
  new Date(now).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

/** a show's time as `m:ss` */
export const clock = (ms: number): string => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
