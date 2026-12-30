// SPDX-License-Identifier: Apache-2.0
// TEXT in live recalculation; the fixture values are cells of the Sheets corpus
// (1904 workbooks whose cached results Excel wrote).
import {
  BooleanValueObject,
  functionText,
  IFunctionService,
  NumberValueObject,
  StringValueObject,
  type BaseFunction,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import { afterAll, expect, it } from 'vitest'

import { installDateFunctions } from '../src/renderer/formula-functions'
import type { UniverRuntime } from '../src/renderer/univer-state'

const [Text] = (functionText as [new (name: string) => BaseFunction, string][]).find(
  ([, name]) => name === 'TEXT',
)!
const executors = new Map<string, BaseFunction>([['TEXT', new Text('TEXT')]])
let date1904 = true
const service = {
  getExecutor: (name: string) => executors.get(name),
  registerExecutors: (...values: BaseFunction[]) => {
    for (const value of values) executors.set(String(value.name), value)
  },
}
const installed = installDateFunctions(
  {
    univer: {
      __getInjector: () => ({ get: (token: unknown) => token === IFunctionService && service }),
    },
  } as unknown as UniverRuntime,
  () => date1904,
)
afterAll(() => installed.dispose())

const text = (value: BaseValueObject, format: string) =>
  executors.get('TEXT')!.calculate(value, StringValueObject.create(format)) as BaseValueObject

it('TEXT formats calendar dates in the workbook epoch', () => {
  date1904 = true
  const serial = NumberValueObject.create(17816.607951388887)
  // DateFormatTests.xlsx, Tests!A2 and A5: =TEXT(C2, B2)
  expect(text(serial, 'd-m-y').getValue()).toBe('11-10-52')
  expect(text(serial, 'dddd-mmmm-yyyy').getValue()).toBe('Saturday-October-1952')
  // DateFormatNumberTests.xlsx, Tests!A2
  expect(text(NumberValueObject.create(1), 'yyyy-mm-dd hh:mm:ss.000').getValue()).toBe(
    '1904-01-02 00:00:00.000',
  )
  // ElapsedFormatTests.xlsx, Tests!A2: elapsed time keeps the serial's magnitude
  expect(text(NumberValueObject.create(3.14159), '[h]:m:s.000').getValue()).toBe('75:23:53.376')
  // Tests!A4
  expect(text(NumberValueObject.create(3.14159), '[s].000').getValue()).toBe('271433.376')
  date1904 = false
  expect(text(serial, 'd-m-y').getValue()).toBe('10-10-48')
})

it('TEXT of a code that is no format is #VALUE!', () => {
  // test.xlsx (ed20d4741c89), sheet18 A4
  expect(text(NumberValueObject.create(1.23), '#"°F""').getValue()).toBe('#VALUE!')
})

it('TEXT formats logical values as TRUE and FALSE text', () => {
  // GeneralFormatTests.xlsx, Tests!A72 and TextFormatTests.xlsx: =TEXT(C, CONCATENATE(";;;", B))
  const general = text(BooleanValueObject.create(true), 'General')
  expect(general.isString()).toBe(true)
  expect(general.getValue()).toBe('TRUE')
  expect(text(BooleanValueObject.create(true), ';;;-@-').getValue()).toBe('-TRUE-')
  expect(text(BooleanValueObject.create(false), ';;;\\@@\\@').getValue()).toBe('@FALSE@')
})
