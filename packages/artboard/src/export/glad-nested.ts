// SPDX-License-Identifier: Apache-2.0
/**
 * Unknown keys inside a field (docs/format/glad.md, Unknown keys inside a field): only the
 * document, page, element and `app` levels are strict. An object nested in a field (an
 * animation, a transition, a caption cue) keeps a key this version does not define and
 * writes it back, and `gladoffice design check` warns about it (`unknown_field`). The keys
 * each nested object may have are generated from the model's types (`NESTED_FIELDS`,
 * tools/gen-glad-fields.ts).
 */
import { COMMON_ELEMENT_FIELDS, ELEMENT_FIELDS } from './glad-fields'
import { NESTED_FIELDS } from './glad-nested-fields'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const COMMON = new Set(COMMON_ELEMENT_FIELDS)
/** at most this many keys are named, the rest counted: a list the caller can spread safely */
const MAX_NAMED = 1000
let keys: Map<string, Set<string>> | undefined
const keysAt = (table: string) =>
  (keys ??= new Map(Object.entries(NESTED_FIELDS).map(([p, k]) => [p, new Set(k.split(' '))]))).get(
    table,
  )

/**
 * The places of the keys no field of the model defines inside the document's fields, as
 * paths of the model (`captions.cues[0].lang`, `pages[1].elements[0].animation.glow`).
 * The levels themselves, `extensions` and elements of a type this version does not know
 * are not looked into.
 */
export function unknownNestedKeys(doc: Json): string[] {
  const found: string[] = []
  let more = 0
  const note = (place: string) => (found.length < MAX_NAMED ? found.push(place) : more++)
  const visit = (value: unknown, table: string, place: string, depth = 0): void => {
    if (depth > 16) return
    if (Array.isArray(value)) {
      value.forEach((item, n) => visit(item, `${table}[]`, `${place}[${n}]`, depth + 1))
      return
    }
    const known = isObject(value) && keysAt(table)
    if (!known) return
    for (const [key, inner] of Object.entries(value as Json))
      if (!known.has(key)) note(`${place}.${key}`)
      else visit(inner, `${table}.${key}`, `${place}.${key}`, depth + 1)
  }
  const fields = (holder: Json, owner: (key: string) => string, place: string, skip: string[]) => {
    for (const [key, value] of Object.entries(holder))
      if (!skip.includes(key) && key !== 'extensions')
        visit(value, `${owner(key)}.${key}`, place ? `${place}.${key}` : key)
  }
  const elements = (list: unknown, place: string, depth = 0): void => {
    if (!Array.isArray(list) || depth > 64) return
    list.forEach((el, n) => {
      if (!isObject(el) || typeof el.type !== 'string' || !ELEMENT_FIELDS[el.type]) return
      const type = el.type
      fields(el, (key) => (COMMON.has(key) ? 'element' : type), `${place}[${n}]`, ['children'])
      elements(el.children, `${place}[${n}].children`, depth + 1)
    })
  }
  const page = (p: unknown, place: string) => {
    if (!isObject(p)) return
    fields(p, () => 'page', place, ['elements'])
    elements(p.elements, `${place}.elements`)
  }
  fields(doc, () => 'doc', '', ['pages', 'masters'])
  if (Array.isArray(doc.pages)) doc.pages.forEach((p, n) => page(p, `pages[${n}]`))
  if (Array.isArray(doc.masters))
    doc.masters.forEach((m, n) => isObject(m) && page(m.page, `masters[${n}].page`))
  if (more) found.push(`(and ${more} more keys inside fields the format does not define)`)
  return found
}
