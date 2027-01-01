// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor (docs/spec/subtitles.md, 9).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { SubtitleController } from '../src/controller.svelte'
import { readDocument } from '@gladoffice/subtitles-core/document'
import { parseClock } from '../src/clock'
import {
  chosen,
  click,
  dialog,
  one,
  open,
  press,
  rows,
  setup,
  srt,
  subtitleFile,
  text,
  type,
  ui,
  written,
} from './harness'

setup()

it('an empty table says so in a row of its own', async () => {
  await open(subtitleFile(''))
  const row = one('[role="rowgroup"] > [role="row"]')
  expect(row.textContent).toContain('No cues yet.')
  expect(row.querySelector('[role="gridcell"]')).not.toBeNull()
  expect(one('[role="grid"]').getAttribute('aria-rowcount')).toBe('2')
})

it('draws only the rows in view of 5,000 cues', async () => {
  await open(subtitleFile(srt(5000)))
  expect(one('[role="grid"]').getAttribute('aria-rowcount')).toBe('5001')
  // ten rows fill the view; a few more are ready beside it
  expect(rows().length).toBeGreaterThanOrEqual(10)
  expect(rows().length).toBeLessThan(30)
  expect(rows()[0]!.textContent).toContain('Cue 1')
  press('End')
  const view = one('[role="rowgroup"]')
  expect(view.scrollTop).toBe(5000 * 44 - 440)
  view.dispatchEvent(new Event('scroll'))
  flushSync()
  expect(rows().at(-1)!.textContent).toContain('Cue 5000')
  expect(rows().length).toBeLessThan(30)
  expect(text().value).toBe('Cue 5000')
})

it('typing in a cue is one undo step', async () => {
  await open(subtitleFile(srt(3)))
  type('Cue 1!')
  type('Cue 1!!')
  expect(ui.handle.undo!()).toBe(true)
  flushSync()
  expect(text().value).toBe('Cue 1')
  expect(ui.handle.undo!()).toBe(false)
  // the same cue after another one was chosen is a step of its own
  type('one')
  press('ArrowDown')
  press('ArrowUp')
  type('two')
  ui.handle.undo!()
  flushSync()
  expect(text().value).toBe('one')
})

it('splits at the caret', async () => {
  await open(subtitleFile('1\n00:00:00,000 --> 00:00:04,000\nHello there, world\n'))
  text().focus()
  text().setSelectionRange(6, 6)
  text().dispatchEvent(new Event('keyup', { bubbles: true }))
  click('toolbar.splitCue')
  expect(rows()).toHaveLength(2)
  const file = await written()
  expect(file).toContain('\nHello\n')
  expect(file).toContain('\nthere, world\n')
})

it('shifts the chosen cues', async () => {
  await open(subtitleFile(srt(3)))
  press('ArrowDown')
  press('ArrowDown', { shiftKey: true })
  expect(chosen()).toBe(2)
  click('toolbar.shift')
  const shift = await dialog('shift')
  const seconds = shift.querySelector<HTMLInputElement>('[data-command="dialog.timing.seconds"]')!
  seconds.value = '0.5'
  seconds.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  shift.querySelector<HTMLButtonElement>('[data-su-action]')!.click()
  flushSync()
  expect(one('[data-su-dialog]')).toBeNull()
  const file = await written()
  expect(file).toContain('00:00:00,000 --> 00:00:01,000')
  expect(file).toContain('00:00:02,500 --> 00:00:03,500')
  expect(file).toContain('00:00:04,500 --> 00:00:05,500')
  expect(ui.handle.undo!()).toBe(true)
  expect(await written()).toBe(srt(3))
})

it('adds, merges and deletes cues, and says why it cannot', async () => {
  await open(subtitleFile(srt(3)))
  press('Insert')
  expect(rows()).toHaveLength(4)
  expect(text().value).toBe('')
  press('Delete')
  expect(rows()).toHaveLength(3)
  press('Home')
  press('a', { ctrlKey: true })
  click('toolbar.mergeCues')
  expect(rows()).toHaveLength(1)
  expect(text().value).toBe('Cue 1\nCue 2\nCue 3')
  ui.handle.undo!()
  flushSync()
  const [first, , third] = rows()
  first!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  third!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, ctrlKey: true }))
  flushSync()
  click('toolbar.mergeCues')
  expect(one('[role="status"]').textContent).toBe('Only cues next to each other can be merged.')
  expect(rows()).toHaveLength(3)
})

it('finds and replaces over the table', async () => {
  await open(subtitleFile(srt(12)))
  press('f', { ctrlKey: true })
  await vi.waitFor(() => expect(one('[data-su-find]')).toBeTruthy())
  const fill = (command: string, value: string) => {
    const field = one<HTMLInputElement>(`[data-command="${command}"]`)
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  fill('find.find', 'cue 1')
  one<HTMLFormElement>('[data-su-find]').requestSubmit()
  flushSync()
  // the next one after the first cue, which is chosen
  expect(text().value).toBe('Cue 10')
  fill('find.replacement', 'No. 1')
  click('find.replaceAll')
  expect(one('[role="status"]').textContent).toBe('4 replacements')
  expect(text().value).toBe('No. 10')
})

it("Escape that cancels an input method's conversion stays in the cue's text and the find bar", async () => {
  await open(subtitleFile(srt(2)))
  text().focus()
  press('Escape', { isComposing: true }, text())
  expect(document.activeElement).toBe(text())
  press('Escape', {}, text())
  expect(document.activeElement).not.toBe(text())
  press('f', { ctrlKey: true })
  await vi.waitFor(() => expect(one('[data-su-find]')).toBeTruthy())
  press('Escape', { isComposing: true }, one('[data-command="find.find"]'))
  expect(one('[data-su-find]')).toBeTruthy()
  press('Escape', {}, one('[data-command="find.find"]'))
  expect(one('[data-su-find]')).toBeNull()
})

it('a finding shows at its cue and Next problem goes to it', async () => {
  await open(
    subtitleFile(
      '1\n00:00:00,000 --> 00:00:03,000\nOne\n\n2\n00:00:02,000 --> 00:00:04,000\nTwo\n\n3\n00:00:05,000 --> 00:00:05,000\nThree\n',
    ),
  )
  expect(one('[data-su-problems]').textContent).toBe('2 problems')
  expect(rows()[0]!.textContent).toContain('Overlaps the next cue by 1000 ms')
  click('status.nextProblem')
  expect(text().value).toBe('Three')
  expect(rows()[2]!.textContent).toContain('The end is not after the start')
})

it('a linked file moves with the chosen cue, and stops when it is unlinked', () => {
  Object.assign(URL, { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} })
  const c = new SubtitleController(readDocument(srt(3), 'srt'), () => {})
  c.link(new File([], 'film.mp4'))
  const pause = vi.fn()
  c.player = { currentTime: 0, pause, play: async () => {} } as unknown as HTMLMediaElement
  c.move(1)
  expect(c.player.currentTime).toBe(2)
  c.seek(2400)
  c.timeHere('start')
  expect(c.cue).toMatchObject({ start: 2400, end: 3000 })
  c.playing = true
  c.unlink()
  expect(pause).toHaveBeenCalled()
  expect([c.playing, c.media]).toEqual([false, undefined])
})

it('a typed time or length is of the cue it was typed for, whichever row is pressed next', async () => {
  await open(subtitleFile(srt(3)))
  const typeIn = (command: string, value: string) => {
    const field = one<HTMLInputElement>(`[data-command="${command}"]`)
    field.focus()
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  const pressRow = (at: number) => {
    rows()[at]!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    flushSync()
  }
  typeIn('cue.start', '0.5')
  pressRow(1)
  expect(one<HTMLInputElement>('[data-command="cue.start"]').value).toBe('00:00:02.000')
  typeIn('cue.end', '2.7')
  pressRow(2)
  typeIn('cue.length', '1.5')
  pressRow(0)
  const times = readDocument(await written(), 'srt').cues.map(({ start, end }) => [start, end])
  expect(times).toEqual([
    [500, 1000],
    [2000, 2700],
    [4000, 5500],
  ])
  // an undo that chooses another cue drops what is typed
  typeIn('cue.start', '0.9')
  ui.handle.undo!()
  flushSync()
  one<HTMLInputElement>('[data-command="cue.start"]').blur()
  flushSync()
  expect(readDocument(await written(), 'srt').cues.map((cue) => cue.start)).toEqual([
    500, 2000, 4000,
  ])
})

it('a cue added where another one starts does not reach into it', () => {
  const c = new SubtitleController(
    readDocument(srt(2).replace('00:00:01,000\n', '00:00:02,000\n'), 'srt'),
    () => {},
  )
  c.add()
  expect(c.cue).toMatchObject({ start: 2000, end: 2000 })
})

it('a cue added among cues out of order ends where the earliest later one starts', () => {
  const at = (from: number, to: number) => `00:00:0${from},000 --> 00:00:0${to},000\nx\n`
  const text = [at(0, 1), at(5, 6), at(2, 3)].map((cue, i) => `${i + 1}\n${cue}`).join('\n')
  const c = new SubtitleController(readDocument(text, 'srt'), () => {})
  c.add()
  expect(c.cue).toMatchObject({ start: 1000, end: 2000 })
})

it('reads a typed time as a clock time or seconds', () => {
  expect(['1:02.5', '00:01:02,500', '62.5', ' 62,5 '].map(parseClock)).toEqual(
    Array(4).fill(62_500),
  )
  expect(parseClock('soon')).toBeNaN()
})
