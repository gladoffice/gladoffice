// SPDX-License-Identifier: Apache-2.0

const two = (n: number) => String(n).padStart(2, '0')

/** `datetime` is Gregorian: a year nearer to today's in the language's own calendar (Thai 2569,
 *  Persian 1405) gives none */
function gregorian(year: number, lang: string): boolean {
  const now = new Date()
  const own = new Intl.DateTimeFormat(lang, { year: 'numeric', numberingSystem: 'latn' })
    .formatToParts(now)
    .find((part) => part.type === 'year')
  const distance = (to: number) => Math.abs(year - to)
  return !own || distance(now.getFullYear()) <= distance(Number(own.value))
}

function day(year: number, month: number, date: number, lang: string): string | undefined {
  if (!gregorian(year, lang)) return
  const iso = `${String(year).padStart(4, '0')}-${two(month)}-${two(date)}`
  const value = new Date(iso)
  if (year > 0 && Number.isFinite(+value) && value.toISOString().startsWith(iso)) return iso
}

/** Read an unambiguous HTML date or time, including a complete date in the page's locale. */
export function semanticDate(source: string, lang: string): string | undefined {
  let text = source
    .normalize('NFKC')
    .replace(/[\u061c\u200e\u200f]/gu, '')
    .trim()
  const digits = new Intl.NumberFormat(lang, { useGrouping: false })
  for (let i = 0; i < 10; i++) text = text.replaceAll(digits.format(i), String(i))
  const time = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(.*?)$/u.exec(text)
  if (time) {
    let hours = Number(time[1])
    const period = time[4]?.toLocaleLowerCase(lang)
    if (period) {
      const format = new Intl.DateTimeFormat(lang, {
        hour: 'numeric',
        hour12: true,
        timeZone: 'UTC',
      })
      const name = (hour: number) =>
        format
          .formatToParts(new Date(Date.UTC(2000, 0, 1, hour)))
          .find((p) => p.type === 'dayPeriod')
          ?.value.toLocaleLowerCase(lang)
      const morning = period === name(1)
      if (hours < 1 || hours > 12 || (!morning && period !== name(13))) return
      hours = (hours % 12) + (morning ? 0 : 12)
    }
    if (hours < 24 && Number(time[2]) < 60 && Number(time[3] ?? 0) < 60)
      return `${two(hours)}:${time[2]}${time[3] ? `:${time[3]}` : ''}`
    return
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text)
  if (iso) return day(Number(iso[1]), Number(iso[2]), Number(iso[3]), lang)

  const parts = (month: 'numeric' | 'long' | 'short', i = 0) =>
    new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month,
      day: 'numeric',
      timeZone: 'UTC',
      calendar: 'gregory',
    }).formatToParts(new Date(Date.UTC(2000, i, 1)))
  const numbers = text.match(/\d+/gu) ?? []
  if (numbers.length === 3 && /^[\d\s./,\-年月日년월일]+$/u.test(text)) {
    const order = parts('numeric')
      .filter((part) => part.type !== 'literal')
      .map((part) => part.type)
    const year = numbers[order.indexOf('year')]
    if (year?.length === 4)
      return day(
        Number(year),
        Number(numbers[order.indexOf('month')]),
        Number(numbers[order.indexOf('day')]),
        lang,
      )
  }
  if (numbers.length !== 2) return
  const year = numbers.find((number) => number.length === 4)
  if (!year) return
  const monthName = text.replace(/[\d\s.,/-]/gu, '').toLocaleLowerCase(lang)
  for (let i = 0; i < 12; i++)
    if (
      ['long', 'short'].some(
        (length) =>
          parts(length as 'long' | 'short', i)
            .find((part) => part.type === 'month')
            ?.value.replace(/[\s.]/gu, '')
            .toLocaleLowerCase(lang) === monthName,
      )
    )
      return day(Number(year), i + 1, Number(numbers.find((number) => number !== year)), lang)
}
