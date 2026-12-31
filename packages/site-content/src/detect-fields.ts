// SPDX-License-Identifier: Apache-2.0
// The fields of articles, from a few of them, as .pages.yml names them (docs/spec/site-content.md, 11).
import { isData, same, type Data } from './data'
import { BODY } from './entry'

export interface Library {
  input: string
  output: string
}
interface Known {
  media?: Library | undefined
  toml: boolean
}

const NAME = /^[\w-]+$/
const LONG = /^(?:description|summary|excerpt|abstract)$/i
/** a page's design: a new article needs it, and no one writes it */
const DESIGN = /^(?:layout|type|templateKey)$/
const MOST_FIELDS = 60
const DATE =
  /^\d{4}([-/])\d\d\1\d\d(?:(T| )\d\d:\d\d(:\d\d)?(\.\d+)?( ?)(Z|[+-]\d\d:\d\d|[+-]\d{4})?)?$/

export const isPicture = (address: string) =>
  /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)(?:[?#].*)?$/i.test(address)

/** `pubDate` as `Pub date` */
export function labelOf(name: string): string {
  const words = name
    .replace(
      /(\p{Ll})(\p{Lu})/gu,
      (_, end: string, start: string) => `${end} ${start.toLowerCase()}`,
    )
    .replace(/[\s_-]+/g, ' ')
    .trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** the form a date is written in, for a field's `format`; none for other text */
function formOf(text: string): string | undefined {
  const [all, sign, between, seconds, , gap, zone] = DATE.exec(text) ?? []
  if (!all || Number.isNaN(Date.parse(all.slice(0, 10)))) return undefined
  const day = `yyyy${sign}MM${sign}dd`
  if (!between) return day
  const offset = zone ? gap! + (/^[+-]\d{4}$/.test(zone) ? 'xx' : 'XXX') : ''
  return `${day}${between === 'T' ? "'T'" : ' '}HH:mm${seconds ? ':ss' : ''}${offset}`
}

/** what most of `all` are */
export function most<T>(all: T[]): T | undefined {
  const counts = new Map<T, number>()
  for (const each of all) counts.set(each, (counts.get(each) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

const kindOf = (value: unknown) =>
  Array.isArray(value) ? 'list' : isData(value) ? 'group' : typeof value

function typeOfTexts(name: string, texts: string[], { media }: Known): Data {
  const forms = texts.filter(Boolean).map(formOf)
  if (forms.length && forms.every(Boolean)) {
    const format = most(forms)!
    return {
      type: 'date',
      ...(format === 'yyyy-MM-dd'
        ? {}
        : { options: { ...(format.includes('HH') ? { time: true } : {}), format } }),
    }
  }
  const pictures = texts.filter(isPicture)
  const inside = media ? pictures.filter((each) => each.startsWith(`${media.output}/`)) : []
  if (inside.length * 2 > texts.filter(Boolean).length) return { type: 'image' }
  const long = LONG.test(name) || texts.some((each) => each.length > 100 || each.includes('\n'))
  return { type: long ? 'text' : 'string' }
}

/** none: what the samples have cannot be said, and stays as it is */
function typeOf(name: string, values: unknown[], known: Known): Data | undefined {
  const kinds = new Set(values.map(kindOf))
  if (kinds.has('string') && [...kinds].every((kind) => kind === 'string' || kind === 'number'))
    return typeOfTexts(name, values.map(String), known)
  if (kinds.size !== 1) return undefined
  const [kind] = kinds
  if (kind === 'number' || kind === 'boolean') return { type: kind }
  if (kind === 'group') {
    const { fields } = fieldsOf(values as Data[], known)
    return fields.length ? { type: 'object', fields } : undefined
  }
  if (kind !== 'list') return undefined
  const items = (values as unknown[][]).flat().filter((each) => each != null)
  // a list in a list has no form
  if (!items.length || items.some(Array.isArray) || (known.toml && items.some(isData)))
    return undefined
  const type = typeOf(name, items, known)
  return type && { ...type, list: true }
}

/** The fields all `samples` agree on, in the order of the first ones, and the keys left as they are. */
export function fieldsOf(samples: Data[], known: Known): { fields: Data[]; left: string[] } {
  const fields: Data[] = []
  const left: string[] = []
  for (const name of new Set(samples.flatMap((each) => Object.keys(each)))) {
    if (name === BODY) continue
    const values = samples.map((each) => each[name]).filter((each) => each != null)
    const type = NAME.test(name) && values.length ? typeOf(name, values, known) : undefined
    if (!type || fields.length === MOST_FIELDS) {
      left.push(name)
      continue
    }
    const enough = samples.length > 2 && values.length === samples.length
    const design =
      samples.length > 2 &&
      values.length * 2 > samples.length &&
      DESIGN.test(name) &&
      values.every((each) => same(each, values[0]))
    const required =
      enough &&
      type.type !== 'boolean' &&
      values.every((each) => each !== '' && !(Array.isArray(each) && !each.length))
    fields.push({
      name,
      label: labelOf(name),
      ...type,
      ...(design ? { hidden: true, default: values[0] } : required ? { required } : {}),
    })
  }
  return { fields, left }
}

/** the field of the text below the front matter */
export function bodyField(bodies: string[], extension: string): Data {
  const field = { name: BODY, label: 'Text' }
  if (extension === 'html') return { ...field, type: 'code', options: { format: 'html' } }
  // without the code in them, which may show anything
  const texts = bodies.map((each) =>
    each.replace(/^ *(```+|~~~+)[^]*?^ *\1/gm, '').replace(/(`+)[^`]*?\1/g, ''),
  )
  if (extension === 'mdx' && texts.some((each) => /^(?:import|export) |<\/?[A-Z]|\{/m.test(each)))
    return { ...field, type: 'code', options: { format: 'mdx' } }
  const has = (sign: string) => texts.some((each) => each.includes(sign))
  const preserve =
    has('{{<') || has('{{%')
      ? ['hugo-shortcodes']
      : [
          ...(has('{{') ? [{ start: '{{', end: '}}' }] : []),
          ...(has('{%') ? [{ start: '{%', end: '%}' }] : []),
        ]
  return { ...field, type: 'rich-text', ...(preserve.length ? { options: { preserve } } : {}) }
}
