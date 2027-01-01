// SPDX-License-Identifier: Apache-2.0
// Tools › Dates (docs/spec/tools.md, Dates), on 1 January 2027 in the United States.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, screen, waitFor, within } from '@testing-library/dom'
import { mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Tool from '../../src/tools/dates/Tool.svelte'
import { forgetKept } from '../../src/tools/kept.svelte'

const KEY = 'gladoffice.tools.holidays'
const DATA = resolve(import.meta.dirname, '../../../../packages/tools-core/src/holidays/data')

let close: (() => Promise<void>) | undefined
const load = vi.fn<(url: string) => Promise<Response>>()

beforeEach(() => {
  forgetKept()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2027-01-01T12:00:00')
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
  load.mockImplementation(async (url) => {
    const file = /([A-Z]{2}\.json)/.exec(url)![1]!
    return new Response(readFileSync(resolve(DATA, file), 'utf8'))
  })
  vi.stubGlobal('fetch', load)
  localStorage.clear()
  location.hash = '#/tools/dates'
})
afterEach(async () => {
  await close?.()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function open(query = '') {
  location.hash = `#/tools/dates${query}`
  const component = mount(Tool, { target: document.body })
  close = () => unmount(component)
}
async function click(name: string | RegExp, role = 'button') {
  fireEvent.click(screen.getByRole(role, { name }))
  await tick()
}
async function type(field: HTMLElement, value: string) {
  fireEvent.input(field, { target: { value } })
  fireEvent.change(field, { target: { value } })
  await tick()
}
async function choose(typed: string) {
  const field = screen.getByRole('combobox', { name: 'Country or region' })
  await type(field, typed)
  fireEvent.keyDown(field, { key: 'Enter' })
  await tick()
}
const day = (date: string) => document.querySelector(`[data-date="${date}"]`)!
const result = (name: string) =>
  document.querySelector(`[data-result="${name}"]`)?.textContent.trim()

it('shows this month with the holidays of the guessed country', async () => {
  open()
  await screen.findByRole('heading', { name: 'Public holidays' })
  expect(screen.getByRole('heading', { name: 'January 2027' })).toBeTruthy()
  expect(day('2027-01-01').getAttribute('aria-current')).toBe('date')
  expect(day('2027-01-01').textContent).toContain("New Year's Day")
  expect(day('2027-01-18').textContent).toContain('Martin Luther King')
  // a guess is neither kept nor put in the address
  expect(localStorage.getItem(KEY)).toBeNull()
  expect(location.hash).toBe('#/tools/dates')
})

it('loads only the file of the chosen country, and keeps the choice', async () => {
  open()
  await screen.findByRole('heading', { name: 'Public holidays' })
  await choose('mainland')
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(document.body.textContent).toContain('announced up to 2027'))
  expect(localStorage.getItem(KEY)).toBe('CN')
  expect(location.hash).toBe('#/tools/dates?place=CN')
})

it('finds the four by "China"', async () => {
  open()
  await type(screen.getByRole('combobox', { name: 'Country or region' }), 'china')
  const codes = screen.getAllByRole('option').map((each) => each.dataset.place)
  expect(codes[0]).toBe('CN')
  expect(codes.sort()).toEqual(['CN', 'HK', 'MO', 'TW'])
})

it("marks China's make-up working days as worked", async () => {
  vi.setSystemTime('2026-02-10T12:00:00')
  open('?place=CN')
  await waitFor(() => expect(day('2026-02-14').className).toContain('worked'))
  expect(day('2026-02-14').className).not.toContain('off')
  expect(day('2026-02-14').textContent).toContain('Working day')
  expect(day('2026-02-17').className).toContain('holiday')
})

it('gives a state its own holidays', async () => {
  vi.setSystemTime('2027-11-02T12:00:00')
  open('?place=AU')
  await screen.findByRole('heading', { name: 'Public holidays' })
  expect(day('2027-11-02').className).not.toContain('holiday')
  await click('State or area', 'combobox')
  await click('Victoria', 'option')
  await waitFor(() => expect(day('2027-11-02').className).toContain('holiday'))
  expect(location.hash).toBe('#/tools/dates?place=AU%2FVIC')
})

it('shows a year of twelve months, and opens one of them', async () => {
  open()
  await screen.findByRole('heading', { name: 'Public holidays' })
  await click('Year')
  expect(screen.getAllByRole('table')).toHaveLength(12)
  await click('July 2027')
  expect(screen.getAllByRole('table')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'July 2027' })).toBeTruthy()
})

it('says that the holidays could not be loaded, and tries again', async () => {
  load.mockRejectedValueOnce(new Error('offline'))
  open('?place=NZ')
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('The public holidays could not be loaded.')
  await click('Try again')
  await screen.findByRole('heading', { name: 'Public holidays' })
})

it('counts the days between two dates both ways, and the working days', async () => {
  open('?tab=between&place=US')
  await type(screen.getByRole('textbox', { name: 'From' }), '01/01/2027')
  await type(screen.getByRole('textbox', { name: 'To' }), '01/31/2027')
  expect(result('days')).toBe('30 days')
  expect(document.body.textContent).toContain('If the first and the last day both count: 31 days')
  // 21 weekdays without New Year's Day and the 18th
  await waitFor(() => expect(result('working')).toBe('19 working days'))
})

it('adds a month to the end of a month, and says so', async () => {
  open('?tab=shift&place=US')
  await type(screen.getByRole('textbox', { name: 'Start date' }), '01/31/2027')
  const field = (name: string) =>
    within(screen.getAllByRole('tabpanel')[0]!).getByLabelText(name, { selector: 'input' })
  await type(field('Days'), '0')
  await type(field('Months'), '1')
  expect(result('date')).toBe('Sunday, February 28, 2027')
  expect(document.body.textContent).toContain('That month has no day 31')
})

it('says an age, and the next birthday', async () => {
  open('?tab=age')
  expect(document.body.textContent).toContain('Enter a date of birth.')
  await type(screen.getByRole('textbox', { name: 'Date of birth' }), '03/15/1990')
  expect(result('age')).toBe('36 years, 9 months, 17 days')
  expect(document.body.textContent).toContain('Next birthday: Monday, March 15, 2027')
})
