// SPDX-License-Identifier: Apache-2.0
/**
 * A `setDataValidation` rule as the Univer rule model (docs/spec/sheets-agent.md, Data
 * validation): the editor installs it in the grid and the CLI hands it to the gateway, whose
 * save writes that model as `<dataValidation>` (xlsx-dv.ts), so the two write the same file.
 * A file's rule comes back as the same model, and the editor's and the CLI's readers describe
 * it in the same words.
 */
import type { DvRule } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

/** Univer's DataValidationErrorStyle: INFO 0, STOP 1, WARNING 2 */
export const DV_ERROR_STYLES = { information: 0, stop: 1, warning: 2 } as const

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

function serial1904(iso: string): string {
  const days = (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1904, 0, 1)) / DAY_MS
  // the 1904 system has no serial before 1904: such a date stays text, as before
  return days >= 0 ? String(days) : iso
}

function criteria(rule: DvRule): Record<string, unknown> {
  switch (rule.kind) {
    case 'list':
      return {
        type: 'list',
        formula1: rule.values.join(','),
        showDropDown: rule.showDropdown ?? true,
      }
    case 'listRef':
      return { type: 'list', formula1: `=${rule.range}`, showDropDown: rule.showDropdown ?? true }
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
 * mapping (xlsx-dv.ts): none is any, a literal list `"a,b"` is `a,b`, a reference or custom
 * formula gains a leading `=`. `listSource` rewrites a list's reference (the editor resolves
 * table columns). Null for a type Univer has not.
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
  let formula1 = rule.formulas[0]
  const formula2 = rule.formulas[1]
  if (type === 'list' && formula1 !== undefined) {
    const literal = formula1.trim()
    // the insert-checkbox degrade writes list "1,0" (xlsx-dv.ts)
    if (literal === '"1,0"') return { type: 'checkbox', ranges, allowBlank: rule.allowBlank }
    formula1 =
      literal.startsWith('"') && literal.endsWith('"')
        ? trimListItems(literal.slice(1, -1))
        : `=${listSource(literal.replace(/^=/, ''))}`
  } else if (type === 'custom' && formula1 !== undefined) {
    formula1 = `=${formula1.replace(/^=/, '')}`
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

/**
 * Excel ignores the spaces around a literal list's items (`"Yes, No"`), Univer splits on the
 * bare comma; a quote is doubled on write, so it is undoubled here or each save grows it.
 */
function trimListItems(items: string): string {
  return items
    .split(',')
    .map((item) => item.trim().replaceAll('""', '"'))
    .join(',')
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

/** read_sheet_features' and `sheet read`'s words for a rule: `list a,b; input "T": "M"`. */
export function dvRuleSummary(rule: DvModelRead): string {
  const parts = [rule.type, rule.operator, rule.formula1, rule.formula2].filter(
    (part) => part !== undefined && part !== '',
  )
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
