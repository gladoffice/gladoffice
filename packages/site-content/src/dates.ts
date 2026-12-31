// SPDX-License-Identifier: Apache-2.0
// Dates in the form a field asks for (docs/spec/site-content.md, 3).
import type { Field } from './config'

const TOKENS = {
  yyyy: '\\d{4}',
  MM: '\\d\\d',
  dd: '\\d\\d',
  HH: '\\d\\d',
  mm: '\\d\\d',
  ss: '\\d\\d',
}
type Token = keyof typeof TOKENS
const PART = /yyyy|MM|dd|HH|mm|ss|'([^']*)'|[^a-zA-Z']/g

/** this device's time as `yyyy-MM-ddTHH:mm:ss` */
export function localNow(date = new Date()): string {
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
}

/** the form of a date field, or none when only its text can be edited: names, zones, 12 hours */
export function dateFormat({ options }: Field): string | undefined {
  const { format, time, timezone } = options
  if (timezone !== undefined) return undefined
  if (typeof format !== 'string') return time === true ? "yyyy-MM-dd'T'HH:mm" : 'yyyy-MM-dd'
  const whole = ['yyyy', 'MM', 'dd'].every((token) => format.split(token).length === 2)
  return whole && !format.replace(PART, '') ? format : undefined
}

/** `yyyy-MM-ddTHH:mm:ss`, or its start, in `format` */
export function writeDate(iso: string, format: string): string {
  const [yyyy = '', MM = '', dd = '', HH = '00', mm = '00', ss = '00'] = iso.split(/[-T:]/)
  const values: Record<Token, string> = { yyyy, MM, dd, HH, mm, ss }
  return format.replace(PART, (part, quoted?: string) => quoted ?? values[part as Token] ?? part)
}

/** a text in `format` as `yyyy-MM-ddTHH:mm:ss`; none when it is no such date */
export function readDate(text: string, format: string): string | undefined {
  const order: Token[] = []
  const pattern = format.replace(PART, (part, quoted?: string) => {
    if (quoted === undefined && part in TOKENS) {
      order.push(part as Token)
      return `(${TOKENS[part as Token]})`
    }
    return (quoted ?? part).replace(/[^\w\s]/g, '\\$&')
  })
  const found = new RegExp(`^${pattern}$`).exec(text)
  if (!found) return undefined
  const at = (token: Token) => (order.includes(token) ? found[order.indexOf(token) + 1] : '00')
  const iso = `${at('yyyy')}-${at('MM')}-${at('dd')}T${at('HH')}:${at('mm')}:${at('ss')}`
  const date = new Date(`${iso}Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(iso) ? iso : undefined
}
