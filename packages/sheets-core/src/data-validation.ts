// SPDX-License-Identifier: Apache-2.0
/**
 * A `setDataValidation` rule as the Univer rule model (docs/spec/sheets-agent.md, Data
 * validation): the editor installs it in the grid and the CLI hands it to the gateway, whose
 * save writes that model as `<dataValidation>` (xlsx-dv.ts), so the two write the same file.
 * A file's rule comes back as the same model, and the editor's and the CLI's readers describe
 * it in the same words.
 */
import { formatCellValue } from './number-format'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { DvRule } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { dvListText, typedChoices, univerListText } from '@gladoffice/xlsx-gateway/glad/dv-list'

/** Univer's DataValidationErrorStyle: INFO 0, STOP 1, WARNING 2 */
export const DV_ERROR_STYLES = { information: 0, stop: 1, warning: 2 } as const

/** Excel's lengths, which the op's schema (`dvRuleSchema`) has too */
export const DV_TEXT_MAX = { errorTitle: 32, error: 255, promptTitle: 32, prompt: 255 } as const

/**
 * `date1904`: the workbook counts dates from 1904, so its dates go in as that system's
 * serials; the grid compares them with the cells and the save writes them as they are. Else
 * ISO text, which Univer and the save both read as the 1900 system.
 */
export function dvRuleModel(rule: DvRule, date1904 = false): Record<string, unknown> {
  const model = { ...criteria(rule), ...options(rule) }
  if (date1904 && model.type === 'date')
    for (const key of ['formula1', 'formula2'] as const)
      if (typeof model[key] === 'string') model[key] = serial1904(model[key])
  return model
}

const DAY_MS = 86_400_000

/** `YYYY-MM-DD`, or with ` HH:mm:ss`, as a 1904-dated workbook's serial; other text as it is */
export function serial1904(iso: string): string {
  const [date, time = '00:00:00'] = iso.split(' ')
  const days = (Date.parse(`${date}T${time}Z`) - Date.UTC(1904, 0, 1)) / DAY_MS
  // the 1904 system has no serial before 1904: such a date stays text, as before
  return days >= 0 ? String(days) : iso
}

export function validationDate(serial: string, date1904: boolean): string {
  const days = serial.trim() ? Number(serial) : NaN
  // Excel's last day, 9999-12-31
  if (!(days >= 0 && days < (date1904 ? 2_957_004 : 2_958_466))) return serial
  return formatCellValue(Number.isInteger(days) ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss', days, {
    date1904,
  })
}

/** The one list of all cells of the rule: without `$` Excel reads it a row lower in each next cell. */
function fixed(range: string): string {
  const at = range.lastIndexOf('!') + 1
  return range.slice(0, at) + range.slice(at).replace(/\$?([A-Z]+)\$?(\d+)/gi, '$$$1$$$2')
}

function criteria(rule: DvRule): Record<string, unknown> {
  switch (rule.kind) {
    case 'list':
      return {
        type: 'list',
        formula1: univerListText(rule.values.join(',')),
        showDropDown: rule.showDropdown ?? true,
      }
    case 'listRef':
      return {
        type: 'list',
        formula1: `=${fixed(rule.range)}`,
        showDropDown: rule.showDropdown ?? true,
      }
    case 'numberBetween':
      return {
        type: 'decimal',
        operator: 'between',
        formula1: String(rule.min),
        formula2: String(rule.max),
      }
    case 'dateBetween':
      return { type: 'date', operator: 'between', formula1: rule.start, formula2: rule.end }
    case 'number':
    case 'date':
    case 'textLength':
      return {
        type: rule.kind === 'number' ? (rule.integer ? 'whole' : 'decimal') : rule.kind,
        operator: rule.operator,
        formula1: String(rule.value),
        ...(rule.value2 === undefined ? {} : { formula2: String(rule.value2) }),
      }
    case 'checkbox':
      return { type: 'checkbox' }
    case 'formula':
      return { type: 'custom', formula1: rule.formula }
    case 'any':
      return { type: 'any' }
  }
}

function options(rule: DvRule): Record<string, unknown> {
  const input = rule.inputTitle !== undefined || rule.inputMessage !== undefined
  return {
    allowBlank: rule.ignoreBlank ?? true,
    showErrorMessage: true,
    ...(input ? { showInputMessage: true } : {}),
    ...(rule.inputTitle !== undefined ? { promptTitle: rule.inputTitle } : {}),
    ...(rule.inputMessage !== undefined ? { prompt: rule.inputMessage } : {}),
    // set even for Stop, the default: Univer refuses a wrong entry only when it is set
    errorStyle: DV_ERROR_STYLES[rule.errorStyle ?? 'stop'],
    ...(rule.errorTitle !== undefined ? { errorTitle: rule.errorTitle } : {}),
    ...(rule.errorMessage !== undefined ? { error: rule.errorMessage } : {}),
  }
}

/** A `<dataValidation>` as the gateway's read_range gives it. */
export interface FileDvRule {
  ranges: { startRow: number; endRow: number; startColumn: number; endColumn: number }[]
  ruleType: string
  operator?: string | undefined
  formulas: string[]
  allowBlank: boolean
  /** OOXML's showDropDown: true hides the in-cell dropdown */
  suppressDropdown: boolean
  showInputMessage: boolean
  showErrorMessage: boolean
  errorStyle?: string | undefined
  errorTitle?: string | undefined
  error?: string | undefined
  promptTitle?: string | undefined
  prompt?: string | undefined
}

const OPERATOR_TYPES = new Set(['whole', 'decimal', 'date', 'time', 'textLength'])
const FILE_TYPES = new Set([
  'any',
  'whole',
  'decimal',
  'list',
  'date',
  'time',
  'textLength',
  'custom',
])

/**
 * A file's rule as the Univer rule a reopened file installs; the inverse of the save's
 * mapping (xlsx-dv.ts): none is any, a literal list `"a,b"` is `a,b`, a reference or formula,
 * also as a limit, gains a leading `=`. `listSource` rewrites a list's reference (both readers resolve
 * table columns with `resolveDvListSource`). Null for a type Univer has not.
 */
export function fileDvRuleModel(
  rule: FileDvRule,
  listSource: (source: string) => string = (source) => source,
): Record<string, unknown> | null {
  const type = rule.ruleType === 'none' ? 'any' : rule.ruleType
  if (!FILE_TYPES.has(type)) return null
  const ranges = rule.ranges.map((area) => ({
    startRow: area.startRow,
    startColumn: area.startColumn,
    endRow: area.endRow,
    endColumn: area.endColumn,
  }))
  let formula1: string | undefined = rule.formulas[0]
  let formula2: string | undefined = rule.formulas[1]
  if (type === 'list' && formula1 !== undefined) {
    const literal = formula1.trim()
    formula1 =
      literal.startsWith('"') && literal.endsWith('"')
        ? trimListItems(literal.slice(1, -1))
        : `=${listSource(literal.replace(/^=/, ''))}`
  } else if (type === 'custom' && formula1 !== undefined) {
    formula1 = `=${formula1.replace(/^=/, '')}`
  } else if (OPERATOR_TYPES.has(type)) {
    formula1 = limit(formula1)
    formula2 = limit(formula2)
  }
  // Excel leaves OOXML's defaults out (operator between, errorStyle stop); Univer enforces a
  // rule only with an operator and refuses an entry only at Stop. A rule that shows no alert
  // lets any entry in, as in Excel, so it is never Stop (the default the save leaves out).
  const operator = rule.operator ?? (OPERATOR_TYPES.has(type) ? 'between' : undefined)
  const style = rule.errorStyle ?? 'stop'
  const errorStyle =
    rule.showErrorMessage || style !== 'stop'
      ? DV_ERROR_STYLES[style as keyof typeof DV_ERROR_STYLES]
      : undefined
  return {
    type,
    ranges,
    allowBlank: rule.allowBlank,
    ...(operator === undefined ? {} : { operator }),
    ...(formula1 === undefined ? {} : { formula1 }),
    // Univer reads a list rule's formula2 as its item colours; LibreOffice writes "0" there,
    // which would paint the validated cells black
    ...(formula2 === undefined || type === 'list' ? {} : { formula2 }),
    ...(type === 'list' ? { showDropDown: !rule.suppressDropdown } : {}),
    ...(rule.showInputMessage ? { showInputMessage: true } : {}),
    ...(rule.showErrorMessage ? { showErrorMessage: true } : {}),
    ...(errorStyle === undefined ? {} : { errorStyle }),
    ...(rule.errorTitle === undefined ? {} : { errorTitle: rule.errorTitle }),
    ...(rule.error === undefined ? {} : { error: rule.error }),
    ...(rule.promptTitle === undefined ? {} : { promptTitle: rule.promptTitle }),
    ...(rule.prompt === undefined ? {} : { prompt: rule.prompt }),
  }
}

/** A limit that is no number is a cell or a formula: as plain text Univer allows every value. */
const limit = (text: string | undefined): string | undefined =>
  text === undefined || !Number.isNaN(Number(text)) ? text : `=${text.replace(/^=/, '')}`

export interface DvListSourceContext {
  definedNames: { name: string; formula: string }[]
  sheets: {
    name: string
    tables: {
      range: { startRow: number; endRow: number; startColumn: number }
      headerRowCount: number
      totalsRowCount?: number | undefined
      name?: string | undefined
      columns?: string[] | undefined
    }[]
  }[]
}

/**
 * A list source that is a structured reference (`tblStaff[NAME]`) or a defined name aliasing
 * one, as the column's data rows on its sheet: Univer's engine and the headless reader have
 * neither. Anything else stays verbatim.
 */
export function resolveDvListSource(source: string, file?: DvListSourceContext): string {
  if (!file) return source
  let target = source.trim()
  if (/^[A-Za-z_\\][\w.\\]*$/.test(target)) {
    const defined = file.definedNames.find(
      (candidate) => candidate.name.toLowerCase() === target.toLowerCase(),
    )
    if (!defined) return source
    target = defined.formula.trim()
  }
  const match = /^([A-Za-z_][\w.]*)\[\[?([^\]]+?)\]?\]$/.exec(target)
  if (!match) return source
  const tableName = match[1] ?? ''
  const columnName = match[2] ?? ''
  for (const sheet of file.sheets) {
    for (const table of sheet.tables) {
      if (table.name?.toLowerCase() !== tableName.toLowerCase()) continue
      const column =
        table.columns?.findIndex((name) => name.toLowerCase() === columnName.toLowerCase()) ?? -1
      const firstRow = table.range.startRow + table.headerRowCount
      const lastRow = table.range.endRow - (table.totalsRowCount ?? 0)
      if (column < 0 || firstRow > lastRow) return source
      const letter = columnLabel(table.range.startColumn + column)
      const sheetName = sheet.name.replaceAll("'", "''")
      return `'${sheetName}'!$${letter}$${firstRow + 1}:$${letter}$${lastRow + 1}`
    }
  }
  return source
}

/**
 * Excel ignores the spaces around a literal list's items (`"Yes, No"`), Univer splits on the
 * bare comma; a quote is doubled on write, so it is undoubled here or each save grows it.
 * Up to dev.4 a list typed in the panel was saved as Univer's JSON: it reads as its choices.
 */
function trimListItems(literal: string): string {
  const text = literal.replaceAll('""', '"')
  if (typedChoices(text)?.length) return dvListText(text) ?? text
  const items = text.split(',').map((item) => item.trim())
  return univerListText(items.join(','))
}

interface DvModelRead {
  type?: string
  operator?: string
  formula1?: string
  formula2?: string
  showInputMessage?: boolean
  promptTitle?: string
  prompt?: string
  showErrorMessage?: boolean
  errorStyle?: number
  errorTitle?: string
  error?: string
}

export function dvRuleSummary(rule: DvModelRead): string {
  const { formula1 = '' } = rule
  const criteria = rule.type?.startsWith('list')
    ? [dvListText(formula1) ?? formula1]
    : [rule.operator, formula1, rule.formula2]
  const parts = [rule.type, ...criteria].filter((part) => part !== undefined && part !== '')
  return [parts.join(' '), ...dvMessages(rule)].join('; ')
}

function dvMessages(rule: DvModelRead): string[] {
  const titled = (head: string, title?: string, text?: string): string =>
    [
      head,
      title === undefined ? '' : ` ${JSON.stringify(title)}`,
      text === undefined ? '' : `: ${JSON.stringify(text)}`,
    ].join('')
  const out: string[] = []
  if (rule.showInputMessage && (rule.promptTitle || rule.prompt))
    out.push(titled('input', rule.promptTitle || undefined, rule.prompt || undefined))
  // a file rule with its alert off keeps its texts and lets every entry in, as in Excel
  if (rule.showErrorMessage && (rule.errorTitle || rule.error || (rule.errorStyle ?? 1) !== 1))
    out.push(
      titled(
        `alert ${Object.entries(DV_ERROR_STYLES).find(([, n]) => n === (rule.errorStyle ?? 1))?.[0] ?? 'stop'}`,
        rule.errorTitle || undefined,
        rule.error || undefined,
      ),
    )
  return out
}
