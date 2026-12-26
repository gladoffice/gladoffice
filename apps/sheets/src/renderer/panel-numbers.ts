// SPDX-License-Identifier: Apache-2.0
// What is typed into Univer's panels is read as in a cell and shown as the Region writes it; the
// rule or filter holds the plain number (docs/spec/editors/spreadsheet-screen.md, Numbers typed in
// the grid library's panels). Loaded with the first panel (validation-dates.ts).
import { createElement, useState, type ComponentProps, type ComponentType, type Ref } from 'react'
import {
  DataValidationType,
  IUniverInstanceService,
  LocaleService,
  UniverInstanceType,
  type Injector,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import { DataValidationModel, DataValidatorRegistryService } from '@univerjs/data-validation'
import { Input, InputNumber } from '@univerjs/design'
import { BASE_FORMULA_INPUT_NAME } from '@univerjs/sheets-data-validation'
import { ComponentManager } from '@univerjs/ui'
import { typedNumber } from '@gladoffice/platform/digits'
import { formatCellValue, isCalendarDatePattern } from '@gladoffice/sheets-core/number-format'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionNumber } from './region-typing'
import { plainNumber } from './text-to-columns'

type Texts = Record<string, string | undefined>
type Rule = { unitId: string; subUnitId: string; ruleId: string }
type Fields = ComponentType<{ value: Texts; onChange(next: Texts): void } & Rule>
/** The cells a limit is for, which the patched panels pass on. */
type Covered = { ranges?: IRange[] | undefined }
type NumberField = {
  render(props: ComponentProps<typeof InputNumber> & Covered, ref: Ref<HTMLInputElement>): unknown
}

/** The field the patched filter panel takes for a condition on numbers. */
const TYPED_VALUE = 'gladoffice-typed-value'
const NUMBER_RULES: string[] = [DataValidationType.DECIMAL, DataValidationType.WHOLE]
/** The rule list's lines with numbers; the others hold the text a rule looks for. */
const CF_NUMBERS =
  /^sheets-conditional-formatting-ui\.preview\.describe\.(?!begins|ends|contains|notContains)/
/** The library keeps digits, a point and a minus of what the reader returns: `1e-7` would be lost. */
const digits = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 })

/** Enough to tell a column of dates; a long one is not read to its end. */
const ROWS_LOOKED_AT = 1000

const numberField = InputNumber as unknown as NumberField
const drawNumberField = numberField.render

export function installPanelNumbers(injector: Injector, date1904: () => boolean): void {
  const plain = (text: string) => plainNumber(text, date1904())

  /** Whether every number of the cells has a date format, or without one the last cell looked at. */
  const holdDates = (ranges: IRange[] | undefined, sheetId?: string) => {
    const book = injector
      .get(IUniverInstanceService)
      .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    const sheet = sheetId ? book?.getSheetBySheetId(sheetId) : book?.getActiveSheet()
    if (!sheet || !ranges?.[0]) return false
    // whole columns and rows have NaN for their ends
    const [column, first] = [ranges[0].startColumn || 0, ranges[0].startRow || 0]
    const end = ranges[0].endRow
    const last = Math.min(
      Number.isNaN(end) ? Infinity : end,
      first + ROWS_LOOKED_AT - 1,
      sheet.getRowCount() - 1,
    )
    const isDate = (row: number) =>
      isCalendarDatePattern(sheet.getComposedCellStyle(row, column)?.n?.pattern ?? '')
    let found = false
    for (let row = first; row <= last; row++) {
      if (typeof sheet.getCellRaw(row, column)?.v !== 'number') continue
      if (!isDate(row)) return false
      found = true
    }
    return found || isDate(last)
  }
  /** A date only where its text is read as the very number again. */
  const shown = (value: string | number | undefined, dates: boolean) => {
    const serial = Number(value)
    if (dates && serial >= 1) {
      const { shortDate } = regionFormats()
      const pattern = Number.isInteger(serial) ? shortDate : `${shortDate} hh:mm:ss`
      const text = formatCellValue(pattern, serial, { date1904: date1904() })
      if (Number(plain(text)) === serial) return text
    }
    return regionNumber(value)
  }

  // every number field of the library; half a number (`1.` of `1.234`) must be one too, as a panel
  // writes 0 over a text that is none. A lone minus is -0, which that 0 does not replace.
  const number = (text: string) => {
    const read = Number(text.trim() === '-' ? '-0' : plain(text))
    return Number.isNaN(read) ? typedNumber(text)?.value : read
  }
  numberField.render = (props, ref) => {
    // Univer gives these limits to its fields of plain numbers. The others count in a unit, per
    // cent or lines, so a percent sign there is no division by a hundred.
    const plainField = props.max === Number.MAX_SAFE_INTEGER
    const parser = (text: string) => {
      const read = number(plainField ? text : text.replace(/\s*%\s*$/, ''))
      return read === undefined ? text : digits.format(read)
    }
    const formatter = (value: string | number | undefined) => shown(value, holdDates(props.ranges))
    return drawNumberField({ parser, formatter, ...props } as typeof props, ref)
  }

  /** Text fields: what is typed stays as typed while it means the value held. */
  const useTyped = (values: Texts, onChange: (next: Texts) => void, dates: boolean) => {
    const [typed, setTyped] = useState<Texts>({})
    const written = Object.fromEntries(
      Object.entries(values).map(([key, value = '']) => {
        const text = typed[key]
        return [key, text !== undefined && plain(text) === value ? text : shown(value, dates)]
      }),
    )
    const change = (next: Texts) => {
      const changed = Object.entries(next).filter(([key, text]) => text !== written[key])
      setTyped({ ...typed, ...Object.fromEntries(changed) })
      onChange({
        ...values,
        ...Object.fromEntries(changed.map(([key, text = '']) => [key, plain(text)])),
      })
    }
    return [written, change] as const
  }

  const components = injector.get(ComponentManager)
  components.register(
    TYPED_VALUE,
    ({
      value,
      onChange,
      ranges,
      ...rest
    }: { value: string; onChange(value: string): void } & Covered) => {
      const [written, change] = useTyped(
        { value },
        (next) => onChange(next.value!),
        holdDates(ranges),
      )
      return createElement(Input, {
        ...rest,
        value: written.value!,
        onChange: (text: string) => change({ value: text }),
      })
    },
  )

  const Limits = components.get(BASE_FORMULA_INPUT_NAME) as Fields | undefined
  if (Limits) {
    components.delete(BASE_FORMULA_INPUT_NAME)
    components.register(BASE_FORMULA_INPUT_NAME, (({ value, onChange, ...rest }) => {
      const { unitId, subUnitId, ruleId } = rest
      const rule = injector.get(DataValidationModel).getRuleById(unitId, subUnitId, ruleId)
      // the same fields hold a text's length
      const dates = NUMBER_RULES.includes(rule?.type ?? '') && holdDates(rule?.ranges, subUnitId)
      const [written, change] = useTyped(value, onChange, dates)
      return createElement(Limits, { ...rest, value: written, onChange: change })
    }) as Fields)
    for (const type of NUMBER_RULES) {
      const validator = injector.get(DataValidatorRegistryService).getValidatorItem(type)
      if (!validator) continue
      const name = validator.generateRuleName.bind(validator)
      validator.generateRuleName = (rule) => {
        const dates = holdDates((rule as typeof rule & Covered).ranges)
        const [formula1, formula2] = [shown(rule.formula1, dates), shown(rule.formula2, dates)]
        return name({ ...rule, formula1, formula2 })
      }
    }
  }

  // the conditional formats' list of rules
  const locale = injector.get(LocaleService)
  const say = locale.t
  locale.t = (key, ...given) => {
    if (!CF_NUMBERS.test(key)) return say(key, ...given)
    const ranges = (given as unknown[]).find(Array.isArray) as IRange[] | undefined
    const args = given.filter((arg) => (arg as unknown) !== ranges)
    const dates = holdDates(ranges)
    // these two are said of texts too, which stay as written; the patched list leaves a number one
    const either = /[.](?:equal|notEqual)$/.test(key)
    const written = (arg: unknown) =>
      either && typeof arg !== 'number' ? arg : shown(arg as string, dates)
    return say(key, ...(args.map(written) as string[]))
  }
}
