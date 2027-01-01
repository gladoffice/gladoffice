// SPDX-License-Identifier: Apache-2.0
// The units of the Tools page (docs/spec/tools.md, Units).
import { unitIds, unitName } from '@gladoffice/tools-core/units'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { forgetKept } from '../../src/tools/kept.svelte'
import { en } from '../../src/tools/units/locales/en'
import { unitLabel } from '../../src/tools/units/strings'
import Units from '../../src/tools/units/Tool.svelte'

let app: Record<string, unknown> | undefined

async function open(query = '') {
  if (app) await unmount(app)
  history.replaceState(null, '', `#/tools/units${query}`)
  app = mount(Units, { target: document.body })
  flushSync()
}
beforeEach(() => {
  localStorage.clear()
  forgetKept()
})
afterEach(async () => {
  if (app) await unmount(app)
  app = undefined
  await setLanguage('en')
})

const side = (name: 'from' | 'to') =>
  document.querySelector<HTMLInputElement>(`[data-unit-side="${name}"]`)!
const values = () => [side('from').value, side('to').value]
function type(name: 'from' | 'to', text: string) {
  side(name).value = text
  side(name).dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function tab(name: string) {
  const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
  tabs.find((each) => each.textContent === name)!.click()
  flushSync()
}
const others = () =>
  Object.fromEntries(
    [...document.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt')!.textContent,
      row.querySelector('dd')!.textContent,
    ]),
  )

test('both sides can be typed in, and the other units follow', async () => {
  await open()
  expect(values()).toEqual(['1', '1.609344'])
  type('from', '2')
  expect(values()).toEqual(['2', '3.218688'])
  expect(others()['meter (m)']).toBe('3,218.688')
  type('to', '10')
  expect(values()).toEqual(['6.21371192237', '10'])
  type('to', 'ten')
  expect(values()).toEqual(['', 'ten'])
  expect(document.querySelector('#units-problem')!.textContent).toBe('Enter a number.')
})

test('Swap exchanges the units and keeps the number', async () => {
  await open('?from=celsius&to=fahrenheit')
  type('from', '100')
  expect(values()).toEqual(['100', '212'])
  document.querySelector<HTMLElement>('.swap')!.click()
  flushSync()
  expect(location.hash).toBe('#/tools/units?from=fahrenheit&to=celsius')
  expect(values()).toEqual(['100', '37.7777777778'])
  type('from', '-500')
  expect(document.querySelector('#units-problem')!.textContent).toMatch(/^Nothing is colder/)
})

test('the address names the units, and the last ones of each kind are remembered', async () => {
  await open('?from=mebibyte&to=megabyte')
  expect(values()).toEqual(['1', '1.048576'])
  tab('Weight')
  expect(location.hash).toBe('#/tools/units?from=pound&to=kilogram')
  document.querySelector<HTMLElement>('.swap')!.click()
  flushSync()
  await open()
  expect(side('from').getAttribute('aria-label')).toBe('From: kilogram (kg)')
  tab('Data')
  expect(values()).toEqual(['1', '1.048576'])
})

test('units that do not belong together in the address are ignored', async () => {
  await open('?from=mile&to=kilogram')
  expect(location.hash).toContain('kilogram')
  expect(side('to').getAttribute('aria-label')).toBe('To: kilometer (km)')
})

test('every unit has a name: the browser’s, or else ours, never both', () => {
  for (const id of unitIds) expect(!!unitName(id, 'en'), id).toBe(!(`unit_${id}` in en))
  expect(unitLabel('mebibyte')).toBe('mebibyte (MiB)')
})

test('names come in the interface language', async () => {
  await setLanguage('fr')
  expect(unitLabel('foot')).toBe('pied (pi)')
  expect(unitLabel('megabyte')).toBe('mégaoctet (Mo)')
})
