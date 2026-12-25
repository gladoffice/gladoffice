// SPDX-License-Identifier: Apache-2.0
// Filter by condition (docs/spec/sheets-agent.md, Filter by condition): the op's conditions as
// the custom filters the Advanced Filter dialog applies and the gateway saves, and a row's
// visibility under them as the editor's filter decides it.
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { compareText } from '@gladoffice/xlsx-gateway/glad/text-order'

export type FilterConditions = NonNullable<
  Extract<WorkbookOperation, { op: 'set_filter_criteria' }>['conditions']
>
export type FilterOperator = FilterConditions['filters'][number]['operator']

export interface CustomFilters {
  readonly and: boolean
  readonly filters: readonly { readonly operator: FilterOperator; readonly val: string }[]
}

export function customFilters(conditions: FilterConditions): CustomFilters {
  return {
    and: conditions.and ?? false,
    filters: conditions.filters.map(({ operator, value }) => ({ operator, val: value })),
  }
}

type CellValue = string | number | boolean | null | undefined

export function customFiltersMatch(customs: CustomFilters, value: CellValue): boolean {
  const results = customs.filters.map((filter) => conditionMatches(filter, value))
  return customs.and ? results.every(Boolean) : results.some(Boolean)
}

// Univer's custom filters (@univerjs/sheets-filter custom-filters.ts), which the editor runs:
// the CLI must hide the same rows the editor shows hidden after a reopen.
function conditionMatches(
  { operator, val }: CustomFilters['filters'][number],
  value: CellValue,
): boolean {
  // Univer reads an operand as a number only in this plain form ("1e2" is text) and a
  // boolean cell as the text TRUE or FALSE
  const numeric = /^-?\d+(\.\d+)?$/.test(val)
  const text =
    typeof value === 'boolean'
      ? value
        ? 'TRUE'
        : 'FALSE'
      : typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : null
  if (operator === 'equal') return text === null ? val === '' : wildcard(val).test(text)
  if (operator === 'notEqual') {
    if (numeric) return typeof value !== 'number' || value !== Number(val)
    if (text === null) return true
    return /[*?]/.test(val) ? !wildcard(val).test(text) : text !== val
  }
  // Univer lets no text through these; Excel compares texts, in the order Sort has
  if (Number.isNaN(Number(val)) && typeof value === 'string' && value !== '') {
    const order = compareText(value, val)
    return order ? operator[0] === (order < 0 ? 'l' : 'g') : operator.endsWith('Equal')
  }
  if (!numeric || typeof value !== 'number') return false
  const bound = Number(val)
  if (operator === 'greaterThan') return value > bound
  if (operator === 'greaterThanOrEqual') return value >= bound
  if (operator === 'lessThan') return value < bound
  return value <= bound
}

function wildcard(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/\\\*/g, '.*').replace(/\\\?/g, '.')}$`, 'i')
}
