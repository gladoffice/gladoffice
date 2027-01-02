// SPDX-License-Identifier: Apache-2.0
// Tools › Timer (docs/spec/tools.md, Timer). No test makes a sound: Web Audio is a stand-in.
import { screen } from '@testing-library/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const notify = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/notices.svelte', () => ({ notify }))

const rung = vi.fn()
const node = () => ({
  connect: (next: unknown) => next,
  disconnect: vi.fn(),
  gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
  frequency: { value: 0 },
  start: rung,
  stop() {},
})
class SilentAudio {
  currentTime = 0
  destination = {}
  createGain = node
  createOscillator = node
  resume = async () => {}
  suspend = async () => {}
}

const COUNTDOWNS = 'gladoffice.tools.countdowns'
const MINUTE = 60_000

// Svelte comes anew with each page, and the harness with it
let page: typeof import('./tools-harness') | undefined
const click = (target: Element) => page!.click(target)
const input = (target: Element, value: string) => page!.input(target, value)

/** the tool as a fresh page of the app opens it */
async function open() {
  vi.resetModules()
  page = await import('./tools-harness')
  const { default: Tool } = await import('../../src/tools/timer/Tool.svelte')
  return page.show(Tool)
}
const digits = () => screen.getAllByRole('timer').map((each) => each.textContent)
const press = (name: string) => click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  })
  vi.setSystemTime('2027-01-01T12:00:00Z')
  vi.stubGlobal('AudioContext', SilentAudio)
  localStorage.clear()
  location.hash = '#/tools/timer'
  document.title = 'Timer'
  rung.mockClear()
  notify.mockClear()
})
afterEach(async () => {
  // a test that never opens the tool has no page
  await page?.cleanup()
  page = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('a quick choice starts at once, and the tab says what is left', async () => {
  await open()
  await press('5 min')
  expect(digits()).toEqual(['5:00'])
  await vi.advanceTimersByTimeAsync(61_000)
  expect(digits()).toEqual(['3:59'])
  expect(document.title).toBe('3:59 · Timer')
})

it('a typed time starts with Start, in any digits, and nothing else does', async () => {
  await open()
  const minutes = screen.getByLabelText('Minutes')
  await input(minutes, 'x')
  expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', true)
  await input(minutes, '٩٠')
  await press('Start')
  expect(digits()).toEqual(['1:30:00'])
})

it('pauses, goes on, and takes a minute more', async () => {
  await open()
  await press('1 min')
  await vi.advanceTimersByTimeAsync(20_000)
  await press('Pause')
  await vi.advanceTimersByTimeAsync(50_000)
  expect(digits()).toEqual(['0:40'])
  expect(document.title).toBe('Timer')
  await press('Add 1 min')
  await press('Continue')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(digits()).toEqual(['1:30'])
})

it('ends on the page, in the tab and with a sound that can be stopped, also after sleep', async () => {
  await open()
  await press('10 min')
  // the computer slept: one tick comes, hours late
  vi.setSystemTime(Date.now() + 300 * MINUTE)
  await vi.advanceTimersByTimeAsync(250)
  expect(digits()).toEqual(['0:00'])
  expect(screen.getByText('Time is up')).toBeTruthy()
  expect(document.title).toBe('Time is up · Timer')
  expect(rung).toHaveBeenCalledTimes(9)
  await press('Stop the sound')
  expect(screen.queryByRole('button', { name: 'Stop the sound' })).toBeNull()
  await press('Start over')
  expect(digits()).toEqual(['10:00'])
  expect(notify).not.toHaveBeenCalled()
})

it('makes no sound when that is turned off, also the next time', async () => {
  const closeFirst = await open()
  await click(screen.getByLabelText('Sound at the end'))
  await closeFirst()
  await open()
  expect(screen.getByLabelText('Sound at the end')).toHaveProperty('checked', false)
  await press('1 min')
  await vi.advanceTimersByTimeAsync(MINUTE + 250)
  expect(digits()).toEqual(['0:00'])
  expect(rung).not.toHaveBeenCalled()
})

it('several run at once, and the tab names the first to end', async () => {
  await open()
  await press('10 min')
  await press('3 min')
  await vi.advanceTimersByTimeAsync(1000)
  expect(digits()).toEqual(['9:59', '2:59'])
  expect(document.title).toBe('2:59 · Timer')
  await click(screen.getAllByRole('button', { name: 'Remove this timer' })[1]!)
  expect(digits()).toEqual(['9:59'])
})

it('goes on while the tool is closed, and tells its end in the app', async () => {
  const close = await open()
  await press('1 min')
  await close()
  expect(document.title).toBe('Timer')
  await vi.advanceTimersByTimeAsync(MINUTE + 250)
  expect(notify).toHaveBeenCalledTimes(1)
  expect(rung).toHaveBeenCalled()
})

it('is there again after a reload', async () => {
  const close = await open()
  await press('3 min')
  await close()
  vi.setSystemTime(Date.now() + MINUTE)
  await open()
  expect(digits()).toEqual(['2:00'])
  expect(JSON.parse(localStorage.getItem(COUNTDOWNS)!)).toHaveLength(1)
})

it('a countdown kept from before a reload ends with its sound and a notice, the tool never opened', async () => {
  const ends = Date.now() + MINUTE
  localStorage.setItem(COUNTDOWNS, JSON.stringify([{ id: 1, length: MINUTE, left: MINUTE, ends }]))
  vi.resetModules()
  await import('../../src/bar-extras')
  await vi.dynamicImportSettled()
  await vi.advanceTimersByTimeAsync(MINUTE + 250)
  expect(rung).toHaveBeenCalled()
  expect(notify).toHaveBeenCalledTimes(1)
})

it('the worker that ticks is fetched as the tool opens, and the page ticks when it cannot load', async () => {
  const workers: { onerror?: () => void }[] = []
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = vi.fn()
      onerror?: () => void
      constructor() {
        workers.push(this)
      }
    },
  )
  await open()
  expect(workers).toHaveLength(1)
  await press('1 min')
  workers[0]!.onerror!()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(digits()).toEqual(['0:40'])
  await press('3 min')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(digits()).toEqual(['0:30', '2:50'])
})

it('a notification comes only once it was allowed, and a refusal is said', async () => {
  const requestPermission = vi.fn(async () => 'denied')
  const shown = vi.fn()
  vi.stubGlobal(
    'Notification',
    class {
      static requestPermission = requestPermission
      constructor(title: string) {
        shown(title)
      }
    },
  )
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await open()
  expect(requestPermission).not.toHaveBeenCalled()
  const choice = screen.getByLabelText('Notification at the end')
  await click(choice)
  await vi.advanceTimersByTimeAsync(0)
  expect(choice).toHaveProperty('checked', false)
  expect(screen.getByRole('alert').textContent).toContain('turned off')
  requestPermission.mockResolvedValue('granted')
  await click(choice)
  await vi.advanceTimersByTimeAsync(0)
  expect(choice).toHaveProperty('checked', true)
  await press('1 min')
  await vi.advanceTimersByTimeAsync(MINUTE + 250)
  expect(shown).toHaveBeenCalledWith('Time is up')
  hidden.mockRestore()
})

it('the stopwatch runs, takes laps and is set back', async () => {
  await open()
  await click(screen.getByRole('tab', { name: 'Stopwatch' }))
  expect(location.hash).toBe('#/tools/timer?tab=stopwatch')
  await press('Start')
  vi.setSystemTime(Date.now() + 5370)
  await press('Lap')
  vi.setSystemTime(Date.now() + 2000)
  await press('Lap')
  await press('Stop')
  const rows = screen.getAllByRole('row').slice(1)
  expect(rows.map((row) => row.textContent.replace(/\s+/g, ' ').trim())).toEqual([
    expect.stringMatching(/^2 ?0:02\.00 ?0:07\.37$/),
    expect.stringMatching(/^1 ?0:05\.37 ?0:05\.37$/),
  ])
  await press('Reset')
  expect(digits()).toEqual(['0:00.00'])
  expect(screen.queryByRole('table')).toBeNull()
})
