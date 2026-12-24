// SPDX-License-Identifier: Apache-2.0
import { parseRange } from '../domain/cell-address'

const COLUMN = /<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g
/** The criteria the grid shows: values and conditions. */
const SHOWN = /<\/?(?:filters?|customFilters?)\b[^>]*>/g

const columnsOf = (filter: string) =>
  Array.from(filter.matchAll(COLUMN), ([, attributes = '', criteria = '']) => ({
    id: Number(/\bcolId="(\d+)"/.exec(attributes)?.[1]),
    attributes: attributes.trimEnd(),
    criteria,
  }))
const refOf = (filter: string) => /\bref="([^"]*)"/.exec(filter)?.[1] ?? ''

/** The filter `written` from the grid with what the file's own one says beside it: date groups,
 *  top 10, colours and icons of the columns it leaves alone, hidden buttons and the sort. */
export function keepFilterParts(file: string, written: string): string {
  const [was, now] = [refOf(file), refOf(written)]
  if (was.split(':')[0] !== now.split(':')[0]) return written
  const { startColumn, endColumn } = parseRange(now)
  const columns = new Map(columnsOf(written).map((column) => [column.id, column]))
  for (const { id, attributes, criteria } of columnsOf(file)) {
    const kept = criteria.replace(SHOWN, '').trim() === '' ? '' : criteria
    const own = columns.get(id)?.criteria ?? kept
    if (id <= endColumn - startColumn && (own || attributes.includes('Button=')))
      columns.set(id, { id, attributes, criteria: own })
  }
  const inside = [...columns.values()]
    .sort((left, right) => left.id - right.id)
    .map(({ attributes, criteria }) =>
      criteria
        ? `<filterColumn${attributes}>${criteria}</filterColumn>`
        : `<filterColumn${attributes}/>`,
    )
    .join('')
  const rest =
    was === now ? (/^<[^>]*[^/]>([\s\S]*)<\//.exec(file)?.[1] ?? '').replace(COLUMN, '') : ''
  return `<autoFilter ref="${now}">${inside}${rest}</autoFilter>`
}
