// SPDX-License-Identifier: Apache-2.0
// What is typed into Univer's panels is read as in a cell and shown as the Region writes it; the
// rule or filter holds the plain number (docs/spec/editors/spreadsheet-screen.md, Numbers typed in
// the grid library's panels). Loaded with the first panel (validation-dates.ts).
import { createElement, useState, type ComponentProps, type ComponentType, type Ref } from 'react'
import {
  CellValueType,
  DataValidationType,
  LocaleService,
  type IDataValidationRule,
  type Injector,
} from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { Input, InputNumber } from '@univerjs/design'
import { BASE_FORMULA_INPUT_NAME } from '@univerjs/sheets-data-validation'
import { ComponentManager } from '@univerjs/ui'
import { typedNumber } from '@gladoffice/platform/digits'
import { regionEditorCell } from './region-typing'
import { typedText } from './text-to-columns'

type Texts = Record<string, string | undefined>
type Fields = ComponentType<{ value: Texts; onChange(next: Texts): void }>
type NumberField = {
  render(props: ComponentProps<typeof InputNumber>, ref: Ref<HTMLInputElement>): unknown
}

/** The field the patched filter panel takes for a condition on numbers. */
const TYPED_VALUE = 'gladoffice-typed-value'
/** The rule list's lines with numbers; the others hold the text a rule looks for. */
const CF_NUMBERS =
  /^sheets-conditional-formatting-ui\.preview\.describe\.(?!begins|ends|contains|notContains)/
/** The library keeps digits, a point and a minus of what the reader returns: `1e-7` would be lost. */
const digits = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 })

const numberField = InputNumber as unknown as NumberField
const drawNumberField = numberField.render

const shown = (value: string | number) =>
  String(regionEditorCell({ v: value, t: CellValueType.NUMBER })!.v)

export function installPanelNumbers(injector: Injector, date1904: () => boolean): void {
  /** The number as the file holds it; a text that is none stays as it is. */
  const plain = (text: string) => {
    const cell = typedText(text, undefined, date1904())
    return cell.t === CellValueType.NUMBER ? String(cell.v) : text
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
    return drawNumberField({ parser, formatter: shown, ...props } as typeof props, ref)
  }

  /** Text fields: what is typed stays as typed while it means the value held. */
  const useTyped = (values: Texts, onChange: (next: Texts) => void) => {
    const [typed, setTyped] = useState<Texts>({})
    const written = Object.fromEntries(
      Object.entries(values).map(([key, value = '']) => {
        const text = typed[key]
        return [key, text !== undefined && plain(text) === value ? text : shown(value)]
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
    ({ value, onChange, ...rest }: { value: string; onChange(value: string): void }) => {
      const [written, change] = useTyped({ value }, (next) => onChange(next.value!))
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
      const [written, change] = useTyped(value, onChange)
      return createElement(Limits, { ...rest, value: written, onChange: change })
    }) as Fields)
  }

  // the panels' lists of rules
  const decimal = injector
    .get(DataValidatorRegistryService)
    .getValidatorItem(DataValidationType.DECIMAL)
  if (decimal) {
    const name = decimal.generateRuleName.bind(decimal)
    decimal.generateRuleName = (rule) =>
      name({
        ...rule,
        formula1: shown(rule.formula1 ?? ''),
        formula2: shown(rule.formula2 ?? ''),
      } as IDataValidationRule)
  }
  const locale = injector.get(LocaleService)
  const say = locale.t
  locale.t = (key, ...args) => say(key, ...(CF_NUMBERS.test(key) ? args.map(shown) : args))
}
