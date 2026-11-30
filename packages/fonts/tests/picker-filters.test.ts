// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md: Design's filter row over the GladOffice fonts (category chips, the
// script select and, for a CJK script, the CJK style chips).
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import FontPicker from '../src/FontPicker.svelte'
import { fontInfo } from '../src/catalog'
import { cjkStyleOf } from '../src/cjkStyles'
import { resetDeviceFonts } from '../src/device'

beforeAll(() => import('../src/urls'), 60_000)
beforeEach(() => {
  resetDeviceFonts()
  // no device font is installed: the list holds only the GladOffice fonts
  vi.stubGlobal(
    'FontFace',
    class {
      load() {
        return Promise.reject(new Error('not installed'))
      }
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const families = () =>
  [...document.querySelectorAll('[role="option"][data-font-family]')].map((o) =>
    o.getAttribute('data-font-family')!,
  )
const chip = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.chips button')].find(
    (b) => b.textContent === label,
  )!

it('a category chip lists only that category and marks itself on', async () => {
  render(FontPicker, { value: 'Inter', onPick: () => {}, filters: true })
  await vi.waitFor(() => expect(families().length).toBeGreaterThan(0))
  const before = families()
  expect(before.some((f) => fontInfo(f)?.c !== 'mono')).toBe(true)
  chip('Mono').click()
  flushSync()
  const mono = families()
  expect(mono.length).toBeGreaterThan(0)
  expect(mono.every((f) => fontInfo(f)?.c === 'mono')).toBe(true)
  expect(chip('Mono').classList.contains('on')).toBe(true)
  expect(chip('All').classList.contains('on')).toBe(false)
  // All lists every category again
  chip('All').click()
  flushSync()
  expect(families().some((f) => fontInfo(f)?.c !== 'mono')).toBe(true)
})

it('the script select keeps the fonts with that script; a CJK script offers the CJK styles', async () => {
  render(FontPicker, { value: 'Inter', onPick: () => {}, filters: true })
  await vi.waitFor(() => expect(families().length).toBeGreaterThan(0))
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Filter by script"]')!
  select.value = 'greek'
  await fireEvent.change(select)
  flushSync()
  const greek = families()
  expect(greek.length).toBeGreaterThan(0)
  expect(greek.every((f) => fontInfo(f)!.s.some((s) => s.startsWith('greek')))).toBe(true)

  select.value = 'chinese-simplified'
  await fireEvent.change(select)
  flushSync()
  expect(families().every((f) => fontInfo(f)!.s.includes('chinese-simplified'))).toBe(true)
  // the category chips give way to the CJK styles
  expect(chip('Mono')).toBeUndefined()
  chip('Kai / Regular script').click()
  flushSync()
  const kai = families()
  expect(kai.length).toBeGreaterThan(0)
  expect(kai.every((f) => cjkStyleOf(f) === 'kai')).toBe(true)

  // back to a western script: the CJK style resets and the categories return
  select.value = 'latin'
  await fireEvent.change(select)
  flushSync()
  expect(chip('Mono')).toBeDefined()
  expect(families().every((f) => fontInfo(f)!.s.some((s) => s.startsWith('latin')))).toBe(true)
})
