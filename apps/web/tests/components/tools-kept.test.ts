// SPDX-License-Identifier: Apache-2.0
// What is typed in a tool outlives a visit elsewhere in the app, and its numbers a change of the
// language (docs/spec/tools.md, The page). jsdom has no Worker: the work runs inline.
import { fireEvent } from '@testing-library/dom'
import { flushSync, type Component } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import Calculator from '../../src/tools/calculator/Tool.svelte'
import Dates from '../../src/tools/dates/Tool.svelte'
import { forgetKept } from '../../src/tools/kept.svelte'
import Qr from '../../src/tools/qr/Tool.svelte'
import Text from '../../src/tools/text/Tool.svelte'
import Units from '../../src/tools/units/Tool.svelte'
import { cleanup, click, input, show } from './tools-harness'

beforeEach(() => {
  localStorage.clear()
  forgetKept()
})
afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
  await setLanguage('en')
})

const fields = () => [
  ...document.querySelectorAll<HTMLInputElement>('textarea, input:not([type="radio"])'),
]
function open(tool: Component, address: string) {
  location.hash = address
  show(tool)
  flushSync()
}

it.each([
  ['Text', Text, '#/tools/text', 0],
  ['the first text of Compare', Text, '#/tools/text?view=compare', 1],
  ['the second text of Compare', Text, '#/tools/text?view=compare', 2],
  ['Calculator', Calculator, '#/tools/calculator', 0],
  ['Percent', Calculator, '#/tools/calculator?part=percent', 3],
  ['Loan', Calculator, '#/tools/calculator?part=loan', 1],
  ['Units', Units, '#/tools/units', 1],
  ['QR code', Qr, '#/tools/qr', 0],
])('what was typed in %s is there again', async (_, tool, address, at) => {
  open(tool as Component, address)
  await input(fields()[at]!, '12')
  await cleanup()
  open(tool as Component, address)
  expect(fields()[at]!.value).toBe('12')
})

it('what a button did to a text can still be taken back', async () => {
  open(Text, '#/tools/text')
  await input(fields()[0]!, 'a')
  await click(document.querySelector('[data-change="upper"]')!)
  await expect.poll(() => fields()[0]!.value).toBe('A')
  await cleanup()
  open(Text, '#/tools/text')
  await click(document.querySelector('[data-undo]')!)
  expect(fields()[0]!.value).toBe('a')
})

it('a date that was chosen is there again, and one that was not is the day of the visit', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 23, 59) })
  open(Dates, '#/tools/dates?tab=age&place=US')
  expect(fields()[1]!.value).toBe('01/01/2027')
  await input(fields()[0]!, '02/29/2000')
  fireEvent.change(fields()[0]!)
  await cleanup()
  vi.setSystemTime(new Date(2027, 0, 2, 0, 1))
  open(Dates, '#/tools/dates?tab=age&place=US')
  expect(fields().map(({ value }) => value)).toEqual(['02/29/2000', '01/02/2027'])
})

it('a number keeps its value when the language changes, in the new one’s form', async () => {
  open(Units, '#/tools/units?from=kilometer&to=meter')
  await input(fields()[0]!, '1.234')
  expect(fields()[1]!.value).toBe('1234')
  await setLanguage('de')
  flushSync()
  expect(fields().map(({ value }) => value)).toEqual(['1,234', '1234'])
  // and when it changes while the tool is closed
  await cleanup()
  await setLanguage('en')
  open(Units, '#/tools/units?from=kilometer&to=meter')
  expect(fields()[0]!.value).toBe('1.234')
  await cleanup()
  open(Calculator, '#/tools/calculator')
  await input(fields()[0]!, '1.234 × (2 + 1,000)')
  await setLanguage('de')
  flushSync()
  expect(fields()[0]!.value).toBe('1,234 × (2 + 1000)')
})
