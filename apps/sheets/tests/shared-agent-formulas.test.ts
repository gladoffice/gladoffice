// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { rebindFormula } from '../src/renderer/ai/shared-agent-formulas'

it.each([
  ['=Data!$A$1:B2+Data!C$3', "='Owner''s input'!$A$1:B2+'Owner''s input'!C$3"],
  ['=SUM(Data!A:A,Data!1:2)', "=SUM('Owner''s input'!A:A,'Owner''s input'!1:2)"],
  ['=IF(A1="Data!A1",Data!B1,0)', "=IF(A1=\"Data!A1\",'Owner''s input'!B1,0)"],
  ['=[External]Data!A1+A2', '=[External]Data!A1+A2'],
  ['=Unknown!A1+local_name', '=Unknown!A1+local_name'],
])(
  'rebinds real local reference tokens without rewriting other formula syntax: %s',
  (formula, expected) => {
    expect(
      rebindFormula(
        formula,
        new Map([['data', 'Data']]),
        new Map([['data', "Owner's input"]]),
        'wb',
      ),
    ).toBe(expected)
  },
)
