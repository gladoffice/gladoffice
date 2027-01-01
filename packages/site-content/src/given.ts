// SPDX-License-Identifier: Apache-2.0
// Some values of an entry over those its file has, for who names only what changes
// (docs/spec/site-content.md, 10).
import type { Collection, Field, SingleFile } from './config'
import { isData, same, type Data } from './data'
import { BODY } from './entry'

type Described = Pick<Collection | SingleFile, 'fields' | 'locales'>

/** a value that is not as in the file and cannot be changed here */
export class NotChangeable extends Error {
  constructor(
    /** its place: `seo.id`, `links[0].id` */
    readonly at: string,
    /** the names there are beside it, where no field has this one */
    readonly known?: string[],
  ) {
    super(at)
    this.name = 'NotChangeable'
  }
}

const dataOf = (value: unknown): Data => (isData(value) ? value : {})
const itemsOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/**
 * `given` over `was`, also inside groups and the languages of a field; null takes a value away, a list is
 * given as a whole. What no field describes, and a field that cannot be changed here, has to stay as it
 * is, or it is a `NotChangeable`.
 */
export function withGiven<T extends Data | unknown[]>(
  given: T,
  was: unknown,
  { fields, locales }: Described,
): T | Data {
  /** the fields inside a group, or one for each language */
  const inside = (field: Field): Field[] | undefined =>
    field.localized && locales?.scheme === 'fields'
      ? locales.codes.map(({ code }) => ({ ...field, name: code, localized: false }))
      : field.type === 'object' && !field.list
        ? field.fields
        : undefined
  const named = (all: Field[], name: string) => all.find((each) => each.name === name)
  const isFixed = (field?: Field) => !field || field.readonly || field.type === 'other'

  function merged(given: Data, was: Data, fields: Field[]): Data {
    const all = { ...was }
    for (const [name, value] of Object.entries(given)) {
      const field = named(fields, name)
      const group = field && inside(field)
      if (value === null && field) delete all[name]
      else all[name] = group && isData(value) ? merged(value, dataOf(was[name]), group) : value
    }
    return all
  }

  /** what of an item of a list cannot be changed: by it an item that moved is found again */
  const fixed = (item: unknown, fields: Field[]): Data =>
    Object.fromEntries(
      Object.entries(dataOf(item)).flatMap(([name, value]) => {
        const field = named(fields, name)
        if (isFixed(field)) return [[name, value]]
        const group = inside(field!)
        const own = group ? fixed(value, group) : {}
        return Object.keys(own).length ? [[name, own]] : []
      }),
    )

  function checkItems(now: unknown[], was: unknown[], fields: Field[], at: string): void {
    const marks = was.map((item) => fixed(item, fields))
    const mine = now.map((item) => fixed(item, fields))
    const lost = marks.some((mark) => !mine.some((each) => same(each, mark)))
    for (const [i, item] of now.entries()) {
      const mark = mine[i]!
      const unmarked = !Object.keys(mark).length
      const moved = unmarked ? -1 : marks.findIndex((each) => same(each, mark))
      // a new item has nothing of the kind, but one that only left it out would lose it
      const isNew = unmarked && !lost && !same(marks[i], mark)
      const old = same(marks[i], mark) || moved < 0 ? was[i] : was[moved]
      check(dataOf(item), isNew ? {} : dataOf(old), fields, `${at}[${i}].`)
    }
  }

  function check(now: Data, was: Data, fields: Field[], at: string): void {
    for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const field = named(fields, name)
      const [value, old] = [now[name], was[name]]
      if (same(value, old)) continue
      if (isFixed(field)) {
        const known = fields.map((each) => each.name)
        throw new NotChangeable(at + name, field || Object.hasOwn(was, name) ? undefined : known)
      }
      const group = inside(field!)
      if (group) check(dataOf(value), dataOf(old), group, `${at}${name}.`)
      else if (field!.type === 'object')
        checkItems(itemsOf(value), itemsOf(old), field!.fields, at + name)
    }
  }

  if (Array.isArray(given)) {
    checkItems(given, itemsOf(was), fields, '')
    return given
  }
  const all = merged(given, dataOf(was), fields)
  // a file without fields is its text alone
  const other = Object.keys(given).find((name) => name !== BODY)
  if (fields.length) check(all, dataOf(was), fields, '')
  else if (other !== undefined) throw new NotChangeable(other, [BODY])
  return all
}
