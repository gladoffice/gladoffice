// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

const loaded = vi.hoisted(() => vi.fn())
vi.mock('../src/shared/desktop-api/save-schema', (original) => {
  loaded()
  return original()
})

afterEach(closeWorkbooks)

it('loads the save request schema on the first save', async () => {
  const b = await liveWorkbook(trickyBook())
  b.sheet('Ledger').getRange('B2').setValue(500)
  expect(loaded).not.toHaveBeenCalled()
  await b.save()
  expect(loaded).toHaveBeenCalledOnce()
})
