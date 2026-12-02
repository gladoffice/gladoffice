// SPDX-License-Identifier: Apache-2.0
// Array and data-table formulas before the formula engine (IronCalc) evaluates a workbook:
// it refuses a legacy array formula, evaluates no arrays and reads a dynamic-array formula
// with implicit intersection, so those cells keep their stored values and their dependents
// read Excel's results. The Sheets save (apps/sheets formula-cache.ts) and the CLI's
// recalculation (packages/cli xlsx-engine.ts) both rewrite worksheets with it.

const ARRAY_FORMULA = /<f\b[^>]*\bt="(?:array|dataTable)"/
const CELL = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g
const FORMULA_ELEMENT = /<f\b[^>]*\/>|<f\b[^>]*>[\s\S]*?<\/f>/

/** A worksheet whose array and data-table formula cells hold only their stored values. */
export function arrayFormulasAsValues(worksheetXml: string): string {
  return worksheetXml.replace(CELL, (cell) =>
    ARRAY_FORMULA.test(cell)
      ? cell.replace(FORMULA_ELEMENT, '').replace(/^(<c\b[^>]*?)\scm="[^"]*"/, '$1')
      : cell,
  )
}
