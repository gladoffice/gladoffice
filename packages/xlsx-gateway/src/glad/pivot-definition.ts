// SPDX-License-Identifier: Apache-2.0
// A PivotTable made since the file was opened, as the definition its saved parts will give
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). Said directly, not by writing
// and reading those parts: the writer would come into the editor with the whole save.
import { formatPivotFormula, parsePivotFormula } from '../domain/pivot-formula'
import { defaultDataFieldCaption } from '../domain/pivot-value-modes'
import type { PivotAddition, PivotAddRowLine, PivotArea } from '../gateway/xlsx-pivot-add'
import type {
  PivotDefinition,
  PivotFieldItem,
  PivotLayoutLine,
  PivotSharedItem,
} from '../gateway/xlsx-pivot'
import { areaText } from './move-references'
import { usedSourceFields } from './pivot-fields'
import { hasDates } from './pivot-members'

/** What a refresh or a slicer can change in a definition: the members of the fields laid out, which
 *  of them are shown, and the lines. */
export interface PivotRefreshLayout {
  readonly members: readonly {
    readonly field: number
    readonly items: readonly PivotSharedItem[]
    readonly shown: readonly PivotFieldItem[]
    /** the one member a report filter shows */
    readonly item: number | null
    /** its new numbers are dates */
    readonly dates: boolean
  }[]
  readonly rowLines: readonly PivotLayoutLine[]
  readonly colLines: readonly PivotLayoutLine[]
}

export function pivotRefreshLayout(definition: PivotDefinition): PivotRefreshLayout {
  const { rowFields, colFields, pageFields, rowLines, colLines } = definition
  const laidOut = new Set([...rowFields, ...colFields, ...pageFields.map(({ field }) => field)])
  return {
    members: [...laidOut]
      .filter((field) => field >= 0)
      .map((field) => ({
        field,
        items: definition.fields[field]!.sharedItems,
        shown: definition.fieldItems[field]!,
        item: pageFields.find((page) => page.field === field)?.item ?? null,
        dates: hasDates(definition.fields[field]!),
      })),
    rowLines,
    colLines,
  }
}

type NewPivot = Omit<PivotAddition, 'worksheetPath' | 'sourceSheetName'>

/** The two axes in one form: a single level may be given in the older one. */
export function pivotAxes(add: NewPivot) {
  const colItems = add.colLevelItems ?? (add.columnItems ? [add.columnItems] : [])
  const each = (items: readonly PivotSharedItem[] = []) =>
    items.map((_, at): PivotAddRowLine => ({ t: 'data', members: [at] }))
  return {
    rows: {
      fields: add.rowFieldIndices,
      items: add.rowLevelItems ?? [add.rowItems],
      hidden: add.rowHiddenItems,
      lines: add.rowLines ?? each(add.rowItems),
    },
    cols: {
      fields:
        add.columnFieldIndices ??
        (add.columnFieldIndex === undefined ? [] : [add.columnFieldIndex]),
      items: colItems,
      hidden: add.colHiddenItems,
      lines: add.colLines ?? each(colItems[0]),
    },
    pages: { fields: add.pageFieldIndices ?? [], items: add.pageLevelItems ?? [], hidden: [] },
  }
}

function axisLines(levels: number, lines: readonly PivotAddRowLine[]): PivotLayoutLine[] {
  const fill = (members: readonly number[]) =>
    Array.from({ length: levels }, (_, level) => members[level] ?? null)
  return [
    ...lines.map(({ t, members }) => ({
      t,
      members: fill(members),
      depth: members.length,
      dataField: 0,
    })),
    { t: 'grand', members: fill([0]), depth: 0, dataField: 0 },
  ]
}

/** Whether its source has no column any more for a field it shows: blanks would be saved for the
 *  values, where Excel says that the field is gone. */
export function losesField(add: PivotAddition): boolean {
  if (!add.sourceColumns?.includes(null)) return false
  const used = usedSourceFields(newPivotDefinition(add, ''))
  return add.sourceColumns.some((column, field) => column === null && used.has(field))
}

export function newPivotDefinition(add: NewPivot, sourceSheet: string): PivotDefinition {
  const { rows, cols, pages } = pivotAxes(add)
  const calculated = add.values.filter(({ formula }) => formula !== undefined)
  const formulas = calculated.map(({ formula }) =>
    formatPivotFormula(parsePivotFormula(formula!, add.fieldNames)),
  )
  const names = [...add.fieldNames, ...calculated.map(({ calcName }) => calcName ?? '')]
  const onAxis = names.map((_, field) => {
    const axis = [rows, cols, pages].find(({ fields }) => fields.includes(field))
    const level = axis?.fields.indexOf(field) ?? 0
    return { items: axis?.items[level] ?? [], hidden: axis?.hidden?.[level] ?? [] }
  })
  const manyValues = add.values.length > 1
  return {
    name: add.name,
    outputRef: areaText(add.location),
    firstDataRow: cols.fields.length + 1,
    firstDataCol: rows.fields.length,
    fields: names.map((name, field) => {
      const { fieldIndex, ...grouping } =
        add.groupings?.find((group) => group.fieldIndex === field) ?? {}
      const formula = formulas[field - add.fieldNames.length]
      const numFmt = add.fieldFormats?.[field] ?? undefined
      return {
        name,
        sharedItems: onAxis[field]!.items,
        ...(numFmt === undefined ? {} : { numFmt }),
        ...(fieldIndex === undefined ? {} : { grouping: grouping as never }),
        ...(formula === undefined ? {} : { formula }),
      }
    }),
    fieldItems: onAxis.map(({ items, hidden }) =>
      items.map((_, x) => ({ x, hidden: hidden.includes(x) })),
    ),
    rowFields: rows.fields,
    colFields: cols.fields.length > 0 ? cols.fields : manyValues ? [-2] : [],
    rowLines: axisLines(rows.fields.length, rows.lines),
    colLines:
      cols.fields.length > 0
        ? axisLines(cols.fields.length, cols.lines)
        : add.values.map((_, at) => ({
            t: 'data',
            members: manyValues ? [at] : [],
            depth: manyValues ? 1 : 0,
            dataField: at,
          })),
    dataFields: add.values.map((value) => {
      const field =
        value.formula === undefined
          ? value.fieldIndex
          : add.fieldNames.length + calculated.indexOf(value)
      return {
        name: value.name ?? defaultDataFieldCaption(value.agg, names[field] ?? ''),
        field,
        subtotal: value.agg,
        showDataAs: value.showDataAs,
        baseField: value.baseFieldIndex,
        baseItem: value.baseItemIndex,
        formula: formulas[calculated.indexOf(value)],
        numFmt: value.numFmt,
      }
    }),
    pageFields: pages.fields.map((field, at) => ({ field, item: add.pageItems?.[at] ?? null })),
    filters: add.filters ?? [],
    sourceSheet,
    sourceRef: areaText(add.sourceArea),
    unsupported: [],
  }
}

/** `add` with the members, the hidden ones and the lines that a refresh or a slicer gave it. */
export function pivotWithDefinition<T extends NewPivot>(
  add: T,
  definition: PivotDefinition,
  location: PivotArea,
): T {
  const items = (field: number) => [...definition.fields[field]!.sharedItems]
  const fieldFormats = add.fieldNames.map((_, field) => definition.fields[field]!.numFmt ?? null)
  const hidden = (field: number) =>
    definition.fieldItems[field]!.flatMap((item) =>
      item.hidden && item.x !== null ? [item.x] : [],
    )
  const lines = (from: readonly PivotLayoutLine[]) =>
    from.flatMap(({ t, members, depth }) =>
      t === 'grand' ? [] : [{ t: t as 'data' | 'default', members: members.slice(0, depth) }],
    ) as { t: 'data' | 'default'; members: number[] }[]
  const cols = pivotAxes(add).cols.fields
  return {
    ...add,
    location,
    ...(fieldFormats.some((format) => format !== null) ? { fieldFormats } : {}),
    rowItems: items(add.rowFieldIndices[0]!),
    rowLevelItems: add.rowFieldIndices.map(items),
    rowHiddenItems: add.rowFieldIndices.map(hidden),
    rowLines: lines(definition.rowLines),
    ...(cols.length > 0
      ? {
          columnFieldIndices: [...cols],
          colLevelItems: cols.map(items),
          colHiddenItems: cols.map(hidden),
          colLines: lines(definition.colLines),
        }
      : {}),
    ...(add.pageFieldIndices ? { pageLevelItems: add.pageFieldIndices.map(items) } : {}),
  }
}
