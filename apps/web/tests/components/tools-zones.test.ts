// SPDX-License-Identifier: Apache-2.0
// Tools › Time zones (docs/spec/tools.md, Time zones), seen from Paris.
import { screen, waitFor, within } from '@testing-library/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.TZ = 'Europe/Paris'
})
import { cleanup, click, input, keyDown, show } from './tools-harness'
import { forgetKept } from '../../src/tools/kept.svelte'
import Tool from '../../src/tools/zones/Tool.svelte'

const KEY = 'gladoffice.tools.zones'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime('2027-03-20T13:02:30Z')
  localStorage.clear()
  forgetKept()
  location.hash = '#/tools/zones'
})
afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
})

const rows = () => screen.getAllByRole('listitem')
const text = (row: HTMLElement) => row.textContent.replaceAll('\u202f', ' ').replace(/\s+/g, ' ')
const open = async () => {
  show(Tool)
  return screen.findByRole('slider')
}
async function add(typed: string) {
  const field = screen.getByRole('combobox')
  await input(field, typed)
  await keyDown(field, 'Enter')
}

it("one's own city is first, and a typed city joins it and is kept", async () => {
  await open()
  expect(rows()).toHaveLength(1)
  expect(text(rows()[0]!)).toContain('Paris')
  expect(text(rows()[0]!)).toContain('2:02 PM')
  await add('tokyo')
  expect(text(rows()[1]!)).toContain('Tokyo')
  expect(text(rows()[1]!)).toContain('10:02 PM')
  expect(localStorage.getItem(KEY)).toBe('Asia/Tokyo')
  expect(location.hash).toBe('#/tools/zones?with=Asia%2FTokyo')
  await click(within(rows()[1]!).getByRole('button', { name: 'Remove Tokyo' }))
  expect(rows()).toHaveLength(1)
  expect(location.hash).toBe('#/tools/zones')
})

it('the slider moves all cities together and names the day where it is another', async () => {
  localStorage.setItem(KEY, 'Asia/Tokyo;America/New_York')
  const slider = await open()
  // the clock changed in New York on 14 March, in Paris it does on 28 March
  await keyDown(slider, 'ArrowRight')
  expect(
    rows().map((row) => row.querySelector('.time')!.textContent.replace('\u202f', ' ')),
  ).toEqual(['2:15 PM', '10:15 PM', '9:15 AM'])
  expect(rows()[1]!.querySelector('.other-day')).toBeNull()
  await input(slider, String(18 * 60 + 5))
  expect(text(rows()[1]!)).toContain('2:00 AM')
  expect(text(rows()[1]!)).toContain('Sunday, March 21')
  await keyDown(slider, 'ArrowLeft')
  expect(text(rows()[0]!)).toContain('5:45 PM')
})

it('says a clock change near the day, and the hours everybody works', async () => {
  localStorage.setItem(KEY, 'America/New_York;Asia/Tokyo')
  await open()
  expect(text(rows()[0]!)).toContain('Clocks go 1 hour forward on Sunday, March 28')
  expect(text(rows()[1]!)).toContain('Clocks go 1 hour forward on Sunday, March 14')
  expect(text(rows()[2]!)).not.toContain('Clocks')
  screen.getByText('There is no time when it is working hours everywhere.')
  await click(screen.getByRole('button', { name: 'Remove Tokyo' }))
  expect(text(document.querySelector('.together')!)).toContain('2:00 PM – 6:00 PM')
})

it('follows the clock until a time is chosen, and again after Now', async () => {
  const slider = await open()
  const now = screen.getByRole('button', { name: 'Now' })
  vi.setSystemTime('2027-03-20T13:04:00Z')
  await vi.advanceTimersByTimeAsync(1000)
  await waitFor(() => expect(text(rows()[0]!)).toContain('2:04 PM'))
  expect(now).toHaveProperty('disabled', true)
  await keyDown(slider, 'PageUp')
  vi.setSystemTime('2027-03-20T13:20:00Z')
  await vi.advanceTimersByTimeAsync(1000)
  expect(text(rows()[0]!)).toContain('3:00 PM')
  await click(now)
  expect(text(rows()[0]!)).toContain('2:20 PM')
})

it('copies the moment in all zones', async () => {
  localStorage.setItem(KEY, 'Asia/Tokyo')
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
  await open()
  await click(screen.getByRole('button', { name: 'Copy this moment in all cities' }))
  await screen.findByText('Copied')
  expect(writeText).toHaveBeenCalledWith(
    expect.stringMatching(
      /^Paris: Saturday, March 20, 2027 at 2:02\sPM \(UTC\+1\)\nTokyo: .*\(UTC\+9\)$/,
    ),
  )
  vi.unstubAllGlobals()
})

it('a city that shares its zone has its own name and place', async () => {
  await open()
  await add('beijing')
  await add('shanghai')
  await add('washington')
  expect(rows().map((row) => row.querySelector('strong')!.textContent)).toEqual([
    'Paris',
    'Beijing',
    'Shanghai',
    'Washington, D.C.',
  ])
  expect(text(rows()[1]!)).toContain('9:02 PM')
  expect(localStorage.getItem(KEY)).toBe('Beijing;Asia/Shanghai;Washington, D.C.')
  await click(within(rows()[2]!).getByRole('button', { name: 'Remove Shanghai' }))
  expect(rows()).toHaveLength(3)
})

it('a link opens its cities, and zones nobody knows are left out', async () => {
  localStorage.setItem(KEY, 'Asia/Tokyo')
  location.hash = '#/tools/zones?with=Asia%2FKolkata;Mars%2FBase;Asia%2FCalcutta'
  await open()
  expect(rows()).toHaveLength(2)
  expect(text(rows()[1]!)).toContain('Kolkata')
  expect(localStorage.getItem(KEY)).toBe('Asia/Tokyo')
})
