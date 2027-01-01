// SPDX-License-Identifier: Apache-2.0
import * as fc from 'fast-check'
import { vi } from 'vitest'

export const requestedRuns = process.env.PROPERTY_RUNS
  ? Number(process.env.PROPERTY_RUNS)
  : undefined
if (requestedRuns) vi.setConfig({ testTimeout: 135000 })
fc.configureGlobal({
  seed: Number(process.env.PROPERTY_SEED ?? 20261230),
  numRuns: requestedRuns ?? 20,
})
fc.installGlobalPlugin(fc.interruptAfterTimeLimit(120000))
export { fc }

export const field = fc.oneof(
  fc.string({ unit: 'grapheme' }),
  fc.constantFrom(
    '',
    '0',
    '1,5',
    '1,2,3',
    'a;b',
    ';',
    '\t',
    '\r',
    '\n',
    '\r\n',
    '"',
    '\ufeff',
    '\u200fשלום',
    '−١٢٫٥',
    '\u00a0',
    '\u202f',
    '你好',
    'क्ष',
    '🧑‍💻',
  ),
  fc
    .array(
      fc.constantFrom(
        'a',
        '1',
        ' ',
        ',',
        ';',
        '"',
        '\t',
        '\r',
        '\n',
        '\ufeff',
        '\u061c',
        'é',
        '\u202f',
      ),
      { maxLength: 14 },
    )
    .map((a) => a.join('')),
)

export const table = fc.integer({ min: 1, max: 5 }).chain((width) =>
  fc.array(fc.array(field, { minLength: width, maxLength: width }), {
    minLength: 1,
    maxLength: 5,
  }),
)
