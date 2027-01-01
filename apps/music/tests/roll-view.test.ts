// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { newScore, TICKS_PER_WHOLE } from '@gladoffice/music-core'
import { playedNotes } from '@gladoffice/music-core/played-notes'
import { en } from '../src/strings'
import { Player } from '../src/player.svelte'
import { pick } from './select-helpers'
import { open, setupEditor } from './editor-open'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
const loaded = vi.hoisted(() => vi.fn())
vi.mock('../src/roll/roll', async (original) => {
  loaded()
  return original()
})
setupEditor()

function tied() {
  const doc = newScore()
  const bars = doc.sections[0]!.bars
  bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 1 }, tie: true }]
  bars[1]!.notes.melody = [
    { pitch: 60, dur: { base: 4 } },
    { pitch: null, dur: { base: 2, dots: 1 } },
  ]
  return doc
}
async function show(editor: Awaited<ReturnType<typeof open>>) {
  const { button, host, controller, key, resize } = editor
  flushSync(() => button('Piano roll').click())
  await vi.dynamicImportSettled()
  flushSync()
  const roll = host.querySelector<HTMLElement>('.music-score.music-roll')!
  expect(roll).toBeTruthy()
  resize(960, 480)
  const grid = roll.querySelector<HTMLElement>('.roll-grid')!
  const note = () => roll.querySelector<HTMLElement>('.roll-note')!
  const notes = () => playedNotes(controller.doc, controller.doc.sections[0]!, controller.track)
  const pointer = (
    type: string,
    x: number,
    y: number,
    target: HTMLElement = grid,
    options: MouseEventInit = {},
  ) =>
    flushSync(() => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...options }),
      )
    })
  const drag = (x: number, dx: number, dy: number) => {
    pointer('pointerdown', x, 945, note())
    pointer('pointermove', x + dx, 945 + dy)
    pointer('pointerup', x + dx, 945 + dy)
  }
  return {
    roll,
    grid,
    note,
    notes,
    pointer,
    drag,
    press: (k: string, opts: KeyboardEventInit = {}) => key(k, opts, roll),
  }
}

it("the toolbar's first open does not load the roll", async () => {
  const editor = await open()
  await vi.dynamicImportSettled()
  expect(loaded).not.toHaveBeenCalled()
  await show(editor)
  expect(loaded).toHaveBeenCalledOnce()
})

it('the toggle shows the roll and back with the same selection', async () => {
  const editor = await open(tied())
  editor.key('ArrowRight')
  editor.key('ArrowRight')
  const before = editor.controller.selection
  const { note, roll } = await show(editor)
  expect(note().classList.contains('music-selected')).toBe(true)
  expect(roll.dir).toBe('ltr')
  flushSync(() => editor.button('Piano roll').click())
  await vi.waitFor(() =>
    expect(editor.host.querySelector('.music-paper .music-selected')).toBeTruthy(),
  )
  expect(editor.controller.selection).toEqual(before)
})

it('a double click writes a note and undo takes it out', async () => {
  const editor = await open(newScore())
  const { pointer, notes, press, note } = await show(editor)
  expect(editor.host.querySelector('.music-status')?.textContent).toContain(en.pianoRollHint)
  pointer('dblclick', 27, 945)
  expect(notes()).toMatchObject([{ pitch: 60, start: 24, ticks: 48 }])
  expect(note().classList.contains('music-selected')).toBe(true)
  press('z', { ctrlKey: true })
  expect(notes()).toEqual([])
})

it('dragging a tied note moves it whole', async () => {
  const { drag, notes, press } = await show(await open(tied()))
  drag(10, 20, -28)
  expect(notes()).toMatchObject([{ pitch: 62, start: 24, ticks: 240 }])
  press('ArrowUp')
  expect(notes()).toMatchObject([{ pitch: 64, start: 24, ticks: 240 }])
})

it('a press on a note of the other voice makes it the edited voice', async () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [
    { pitch: null, dur: { base: 1 } },
    { pitch: 60, dur: { base: 1 }, voice: 2 },
  ]
  const { note, pointer } = await show(await open(doc))
  expect(note().classList.contains('other')).toBe(true)
  pointer('pointerdown', 20, 945, note())
  pointer('pointerup', 20, 945)
  expect(note().classList.contains('other')).toBe(false)
})

it('dragging the end changes the length', async () => {
  const { drag, notes } = await show(await open(tied()))
  drag(198, 20, -28)
  expect(notes()).toMatchObject([{ pitch: 60, start: 0, ticks: 264 }])
})

it('Delete removes a tied note whole', async () => {
  const { drag, notes, press } = await show(await open(tied()))
  drag(10, 0, 0)
  press('Delete')
  expect(notes()).toEqual([])
  press('z', { ctrlKey: true })
  expect(notes()).toMatchObject([{ pitch: 60, ticks: 240 }])
})

it('the roll keeps the notes in the page few on a long song', async () => {
  const doc = newScore()
  doc.sections[0]!.bars = Array.from({ length: 4000 }, () => ({
    notes: { melody: [{ pitch: 60, dur: { base: 1 as const } }] },
  }))
  const { roll } = await show(await open(doc, undefined, false))
  roll.scrollLeft = 160 * 3500
  flushSync(() => roll.dispatchEvent(new Event('scroll')))
  expect(roll.querySelector('[aria-label="Bar 3501"]')).toBeTruthy()
  for (const selector of ['.roll-note', '.music-bar-number']) {
    const count = roll.querySelectorAll(selector).length
    expect(count).toBeGreaterThan(4)
    expect(count).toBeLessThan(20)
  }
})

it('a chord pitch moves on its own and Escape cancels a drag', async () => {
  const doc = tied()
  const event = doc.sections[0]!.bars[0]!.notes.melody![0]!
  event.chord = [64]
  event.tie = [60]
  const editor = await open(doc)
  const { pointer, roll, notes, press } = await show(editor)
  const high = roll.querySelector<HTMLElement>('.roll-note[data-pitch="64"]')!
  pointer('pointerdown', 30, 889, high)
  pointer('pointerup', 30, 889)
  expect(editor.controller.pitch).toBe(64)
  pointer('pointerdown', 30, 889, high)
  pointer('pointermove', 50, 875)
  expect(high.textContent).toContain('F4')
  press('Escape')
  pointer('pointerup', 50, 875)
  expect(editor.controller.canUndo).toBe(false)
  press('ArrowUp', { ctrlKey: true })
  expect(notes().map((n) => n.pitch)).toEqual([60, 76])
  expect(editor.controller.pitch).toBe(76)
  press('Backspace')
  expect(notes()).toMatchObject([{ pitch: 60, ticks: 240 }])
})

it('a move beyond the instrument and an entry inside a triplet explain the refusal', async () => {
  const editor = await open(tied())
  const { drag, pointer } = await show(editor)
  drag(10, 0, -49 * 14)
  expect(editor.host.querySelector('.music-message')?.textContent).toBe(en.pitchOutOfRange)
  expect(editor.controller.canUndo).toBe(false)
  const result = editor.controller.apply([
    { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/8;3:2/8 D4/8 E4/8 r/4 r/2' },
  ])
  expect(result).toHaveProperty('step')
  flushSync()
  const before = editor.controller.doc
  pointer('dblclick', 12, 805)
  expect(editor.host.querySelector('.music-message')?.textContent).toBe(en.tupletInTheWay)
  expect(editor.controller.doc).toBe(before)
})

it('a band selects a range and dragging moves it in one step', async () => {
  const editor = await open()
  const { pointer, roll, notes, drag, press } = await show(editor)
  pointer('pointerdown', 1, 956)
  pointer('pointermove', 65, 924)
  pointer('pointerup', 65, 924)
  expect(roll.querySelectorAll('.music-selected')).toHaveLength(2)
  drag(10, 10, 14)
  expect(notes().slice(0, 2)).toMatchObject([
    { pitch: 59, start: 12 },
    { pitch: 60, start: 60 },
  ])
  press('z', { ctrlKey: true })
  expect(notes().slice(0, 2)).toMatchObject([
    { pitch: 60, start: 0 },
    { pitch: 61, start: 48 },
  ])
})

it('wheel and fit affect only the roll zoom', async () => {
  const editor = await open(tied())
  const { roll, note, press } = await show(editor)
  flushSync(() =>
    roll.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -10, bubbles: true })),
  )
  expect(parseFloat(note().style.width)).toBeCloseTo(220)
  editor.resize(416, 480)
  press('0', { code: 'Digit0', ctrlKey: true })
  expect(parseFloat(note().style.width)).toBeCloseTo(100)
  flushSync(() => editor.button('Piano roll').click())
  expect(editor.host.querySelector<HTMLElement>('.music-paper')?.style.zoom).toBe('0.87')
})

it('a pitch arrow skips the next member of the chord', async () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, chord: [62], dur: { base: 1 } }]
  const { drag, press, notes } = await show(await open(doc))
  drag(10, 0, 0)
  press('ArrowUp')
  expect(
    notes()
      .map((n) => n.pitch)
      .sort(),
  ).toEqual([62, 64])
})

it('changing tracks shows the other notes and the ruler extends a shared loop', async () => {
  const editor = await open()
  const { roll, note } = await show(editor)
  pick(roll.querySelector<HTMLElement>('.roll-corner [role="combobox"]')!, 'low')
  expect(note().dataset.pitch).toBe('48')
  flushSync(() => editor.button('Bar 1').click())
  flushSync(() =>
    editor
      .button('Bar 2')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })),
  )
  flushSync(() => editor.button(en.loop).click())
  expect(roll.querySelectorAll('.music-loop-band')).toHaveLength(2)
  flushSync(() => editor.button('Piano roll').click())
  await vi.waitFor(() =>
    expect(editor.host.querySelectorAll('.music-bar-number.selected')).toHaveLength(2),
  )
})

it('a double tap enters once and read-only or locked songs refuse it', async () => {
  const editor = await open(newScore())
  const { grid, notes } = await show(editor)
  function tap(x: number) {
    for (const type of ['pointerdown', 'pointerup'])
      flushSync(() =>
        grid.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: 945 }),
        ),
      )
  }
  tap(1)
  expect(notes()).toHaveLength(0)
  tap(1)
  expect(notes()).toHaveLength(1)
  editor.controller.readOnly = true
  tap(61)
  tap(61)
  expect(editor.host.querySelector('.music-message')?.textContent).toBe(en.newerFile)
  editor.controller.readOnly = false
  editor.controller.lockedElsewhere = true
  tap(81)
  tap(81)
  expect(notes()).toHaveLength(1)
})

it('playback follows the written bar of a repeated section by pages', async () => {
  const player = new Player()
  const doc = tied()
  doc.form = ['a', 'a']
  doc.global.bpm = 60
  const editor = await open(doc, player)
  const { roll } = await show(editor)
  editor.resize(396, 480)
  flushSync(() => {
    player.at = 25
    player.playing = true
  })
  expect(roll.querySelector<HTMLElement>('.music-cursor')?.style.transform).toBe(
    'translateX(360px)',
  )
  expect(roll.scrollLeft).toBe(300)
  player.dispose()
})

it('a band selects a whole chord even when it touches one pitch', async () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, chord: [67], dur: { base: 1 } }]
  const { pointer, roll } = await show(await open(doc))
  pointer('pointerdown', 1, 956)
  pointer('pointermove', 65, 945)
  pointer('pointerup', 65, 945)
  expect(roll.querySelectorAll('.music-selected')).toHaveLength(2)
})

it('the lane under the roll shapes any track, accompaniment too, in the bar the point lies in', async () => {
  const editor = await open(newScore())
  const { roll } = await show(editor)
  const { controller } = editor
  const button = roll.querySelector<HTMLButtonElement>('[data-command="music.curves"]')!
  flushSync(() => button.click())
  const lane = () => roll.querySelector<SVGElement>('.curve-lane svg')!
  pick(roll.querySelector<HTMLElement>('.roll-curve [role="combobox"]')!, 'pad')
  const key = (target: Element, key: string) =>
    flushSync(() =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
    )
  key(lane(), 'Enter')
  key(lane().querySelector('circle')!, 'ArrowDown')
  const curves = (bar: number) => controller.doc.sections[0]!.bars[bar - 1]!.curves
  expect(curves(1)).toEqual({ pad: { volume: [{ at: 0, value: -1 }] } })
  const said = () => lane().querySelector('circle')!.getAttribute('aria-valuetext')
  key(lane().querySelector('circle')!, 'ArrowRight')
  expect(said()).toBe('Bar 1 · beat 1.25, -1 dB')
  for (let i = 1; i < 16; i++) key(lane().querySelector('circle')!, 'ArrowRight')
  expect(said()).toBe('Bar 2 · beat 1, -1 dB')
  expect([curves(1), curves(2)]).toEqual([undefined, { pad: { volume: [{ at: 0, value: -1 }] } }])
  // a 64th after beat 4 is 4.06, without the tail of a binary fraction
  const { id } = controller.doc.sections[0]!
  const points = [{ at: (3 + 1 / 16) * (TICKS_PER_WHOLE / 4), value: -1 }]
  flushSync(() =>
    controller.apply([
      { op: 'setTrackCurve', track: 'pad', param: 'volume', section: id, bar: 2, points },
    ]),
  )
  expect(said()).toBe('Bar 2 · beat 4.06, -1 dB')
})
