// SPDX-License-Identifier: Apache-2.0
// What a chart film shows of a table (docs/spec/data-film.md, Notices): the names and periods it
// has room for, what it says about the rest, and why a table makes none. Apart from the drawing,
// since the Sheets dialog and assistant need only this; the shell makes the film for them.
import type { FilmUnit } from './data-film-number'

/** a table of names and periods, a value for each pair (sheets-core/film-table) */
export interface FilmTable {
  names: string[]
  periods: string[]
  /** by name, then period; null: no value */
  values: (number | null)[][]
  unit?: FilmUnit
  /** what the values are, where the table says it */
  title?: string
  /** how much the reading left out or put together, for the notices */
  left?: { hidden?: number; totals?: number; summed?: number; unnamed?: number }
}

/** the looks a film is drawn in (data-film-look.ts), by their style's id; the first by default */
export const FILM_STYLES = ['isotype', 'swiss', 'editorial', 'dark-tech', 'chalkboard'] as const
export type FilmStyle = (typeof FILM_STYLES)[number]

export const FILM_KINDS = ['race', 'columns', 'line', 'ring'] as const
export type FilmKind = (typeof FILM_KINDS)[number]
/** the length a film may have, seconds */
export const FILM_SECONDS = [10, 180] as const

export interface FilmOptions {
  kind: FilmKind
  style?: FilmStyle
  title?: string
  seconds?: number
  portrait?: boolean
  /** the Region's locale: how values are written */
  locale: string
  /** what a ring calls the names it has no room for; "Other" */
  rest?: string
}

export type FilmProblem = 'no-names' | 'no-periods' | 'negative' | 'empty'
/** what a film leaves out or fills in (the spec, Notices) */
export interface FilmNotice {
  code: 'periods' | 'names' | 'gaps' | 'rest' | 'last' | 'hidden' | 'totals' | 'summed' | 'unnamed'
  n: number
  of?: number
  period?: string
}

/** the problems and notices in English, for the CLI and the assistant; the dialog has its own */
export const PROBLEM_TEXT: Record<FilmProblem, string> = {
  'no-names': 'a race needs two names or more',
  'no-periods': 'a line needs two periods or more',
  negative: 'a ring cannot show negative values',
  empty: 'a ring needs a value above 0',
}
const NOTICES: Record<FilmNotice['code'], (n: FilmNotice) => string> = {
  periods: ({ n }) => `one period in ${n} is shown`,
  names: ({ n, of }) => `${n} of ${of} names are shown at a time`,
  gaps: ({ n }) => `${n} missing value(s) were bridged between their neighbours`,
  rest: ({ n }) => `${n} names are together in Other`,
  last: ({ period, of }) => `only the last of ${of} periods is shown (${period})`,
  hidden: ({ n }) => `${n} hidden row(s) or column(s) are left out`,
  totals: ({ n }) => `${n} row(s) or column(s) of totals are left out`,
  summed: ({ n }) => `${n} value(s) were added to another of the same name and period`,
  unnamed: ({ n }) => `${n} value(s) without a name or a period are left out`,
}
export const noticeText = (n: FilmNotice): string => NOTICES[n.code](n)

/** a table is shown in at most this many periods: a keyframes step holds 64 keys */
const PERIODS = 60
const ROOM: Record<FilmKind, [landscape: number, portrait: number]> = {
  race: [10, 10],
  columns: [12, 8],
  line: [8, 6],
  ring: [8, 8],
}
const across = (t: FilmTable): FilmTable => ({
  ...t,
  names: t.periods.map((p) => p || (t.title ?? '')),
  periods: t.names,
  values: t.periods.map((_, p) => t.values.map((row) => row[p] ?? null)),
})

/** a gap between two values, bridged evenly */
function bridged(row: (number | null)[]): { row: (number | null)[]; gaps: number } {
  const out = [...row]
  let gaps = 0
  let last = -1
  row.forEach((v, i) => {
    if (v === null) return
    if (last >= 0)
      for (let k = last + 1; k < i; k++, gaps++)
        out[k] = row[last]! + ((v - row[last]!) * (k - last)) / (i - last)
    last = i
  })
  return { row: out, gaps }
}

/** the names' order by their last period, the largest first; ties as in the table */
export function largest(t: FilmTable): number[] {
  const last = (i: number) => t.values[i]!.at(-1) ?? -Infinity
  return t.names
    .map((_, i) => i)
    .sort((a, b) => (last(b) > last(a) ? 1 : last(b) < last(a) ? -1 : a - b))
}

export const only = (t: FilmTable, keep: readonly number[]): FilmTable => ({
  ...t,
  names: keep.map((i) => t.names[i]!),
  values: keep.map((i) => t.values[i]!),
})

/** the table a film of `kind` shows, what it leaves out, and why there is none */
export function filmPlan(
  source: FilmTable,
  { kind, portrait, rest = 'Other' }: Pick<FilmOptions, 'kind' | 'portrait' | 'rest'>,
): { table: FilmTable; notices: FilmNotice[]; problem?: FilmProblem; seconds: number } {
  const notices: FilmNotice[] = (['hidden', 'totals', 'summed', 'unnamed'] as const).flatMap(
    (code) => {
      const n = source.left?.[code]
      return n ? [{ code, n }] : []
    },
  )
  const room = ROOM[kind][portrait ? 1 : 0]
  // values of no named period: a line goes along their labels; one row: a ring shares it out
  let table =
    (kind === 'line' && source.periods.length === 1 && !source.periods[0]) ||
    (kind === 'ring' && source.names.length === 1)
      ? across(source)
      : source
  const total = table.periods.length
  if (kind === 'ring') {
    const at = total - 1
    table = {
      ...table,
      periods: [table.periods[at]!],
      values: table.values.map((row) => [row[at] ?? null]),
    }
    const there = largest(table).filter((i) => table.values[i]![0] !== null)
    const left = there.slice(room - 1)
    if (total > 1) notices.push({ code: 'last', n: 1, of: total, period: table.periods[0]! })
    const amounts = there.map((i) => table.values[i]![0]!)
    const problem = amounts.some((v) => v < 0)
      ? 'negative'
      : amounts.every((v) => v === 0)
        ? 'empty'
        : undefined
    const shown = only(table, left.length > 1 ? there.slice(0, room - 1) : there)
    if (left.length > 1) {
      notices.push({ code: 'rest', n: left.length })
      shown.names.push(rest)
      shown.values.push([left.reduce((sum, i) => sum + table.values[i]![0]!, 0)])
    }
    return { table: shown, notices, seconds: 12, ...(problem ? { problem } : {}) }
  }
  const every = Math.ceil(total / PERIODS)
  if (every > 1) {
    const kept = table.periods.map((_, i) => i).filter((i) => (total - 1 - i) % every === 0)
    notices.push({ code: 'periods', n: every })
    table = {
      ...table,
      periods: kept.map((i) => table.periods[i]!),
      values: table.values.map((row) => kept.map((i) => row[i] ?? null)),
    }
  }
  const rows = table.values.map(bridged)
  const gaps = rows.reduce((sum, r) => sum + r.gaps, 0)
  if (gaps) notices.push({ code: 'gaps', n: gaps })
  table = { ...table, values: rows.map((r) => r.row) }
  const there = table.names.map((_, i) => i).filter((i) => table.values[i]!.some((v) => v !== null))
  table = only(table, there)
  if (table.names.length > room) {
    notices.push({ code: 'names', n: room, of: table.names.length })
    // a race takes them all: who is among its ten changes
    if (kind !== 'race')
      table = only(
        table,
        largest(table)
          .slice(0, room)
          .sort((a, b) => a - b),
      )
  }
  const problem =
    kind === 'race' && table.names.length < 2
      ? 'no-names'
      : kind === 'line' && table.periods.length < 2
        ? 'no-periods'
        : undefined
  const seconds = Math.min(45, Math.max(14, Math.round(8 + 0.6 * table.periods.length)))
  return { table, notices, seconds, ...(problem ? { problem } : {}) }
}

/** the kind a table suggests */
export function filmKind(t: FilmTable): FilmKind {
  if (t.periods.length < 3) return 'columns'
  return t.names.length < 4 ? 'line' : 'race'
}
