// SPDX-License-Identifier: Apache-2.0
// Voices 2 to 4 on the score with the mouse and by touch (docs/spec/music/editor.md, Voices 2
// to 4), and which voice's note is under the pointer.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { voiceEvents, type VoiceNo } from '@gladoffice/music-core'
import type { DrawnEvent, DrawnStaff } from '../src/notation'
import { noteAt } from '../src/score-hit'
import { en } from '../src/strings'
import { open, score, setupEditor } from './editor-open'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()

const quarters = (pitches: (number | null)[], voice?: 3) =>
  pitches.map((pitch) => ({ pitch, dur: { base: 4 as const }, ...(voice ? { voice } : {}) }))

async function openVoice3(doc = score()) {
  const ui = await open(doc)
  await ui.actualSize()
  const { host, controller } = ui
  const button = `.music-voice[aria-label="${en.voiceN.replace('{n}', '3')}"]`
  flushSync(() => host.querySelector<HTMLButtonElement>(button)!.click())
  const fire = (type: string, x: number, y: number, pointerType: string) => {
    host.querySelector('.music-system-svg')!.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    )
    flushSync()
  }
  /** the selection mark of an event of voice 3 */
  const mark = (bar: number, note: number) => {
    controller.select({ section: 'a', bar, note, voice: 3 })
    flushSync()
    const { style } = host.querySelector<HTMLElement>('.music-selected.focus')!
    const [x, y, w, h] = [style.left, style.top, style.width, style.height].map(Number.parseFloat)
    controller.select(null)
    flushSync()
    return { x: x!, y: y!, w: w!, h: h! }
  }
  const events = (bar: number, voice: VoiceNo = 3) =>
    voiceEvents(controller.doc.sections[0]!.bars[bar - 1]!.notes.melody!, voice)
  return { ...ui, fire, mark, events }
}

describe('music voices 2 to 4 on the score', () => {
  it('two taps write into voice 3 of a bar without it, and a drag moves its note alone', async () => {
    const doc = score()
    doc.sections[0]!.bars[1]!.notes.melody = [{ pitch: null, dur: { base: 1 } }]
    const { host, controller, fire, mark, events } = await openVoice3(doc)
    const rest = mark(2, 1)
    const tap = () => {
      fire('pointerdown', rest.x + rest.w / 2, rest.y + rest.h / 2, 'touch')
      fire('pointerup', rest.x + rest.w / 2, rest.y + rest.h / 2, 'touch')
    }
    tap()
    expect(events(2)).toEqual([])
    tap()
    const written = events(2)[0]!.pitch!
    expect(written).toBeGreaterThan(0)
    await vi.waitFor(() => expect(host.querySelector('[data-voice="3"]')).toBeTruthy())
    const note = mark(2, 1)
    const x = note.x + note.w / 2
    let head = -1
    for (let y = note.y; y <= note.y + note.h && head < 0; y++) {
      fire('pointermove', x, y, 'mouse')
      if (host.querySelector('.music-system-svg')!.classList.contains('over-head')) head = y
    }
    expect(head).toBeGreaterThan(0)
    fire('pointerdown', x, head, 'mouse')
    fire('pointermove', x, head + 20, 'mouse')
    fire('pointerup', x, head + 20, 'mouse')
    expect(events(2)[0]!.pitch).toBeLessThan(written)
    expect(events(2, 1)).toEqual([{ pitch: null, dur: { base: 1 } }])
    controller.undo()
    expect(events(2)[0]!.pitch).toBe(written)
    controller.undo()
    expect(events(2)).toEqual([])
  })

  it('a band over several voices selects the notes of the edited one', async () => {
    const doc = score()
    doc.sections[0]!.bars[0]!.notes.melody!.push(...quarters([72, 74, 76, 77], 3))
    const { controller, fire, mark } = await openVoice3(doc)
    const from = mark(1, 1)
    const to = mark(1, 4)
    const end = [to.x + to.w, to.y + to.h] as const
    // left of the first note's box, so the press is on no note
    fire('pointerdown', from.x - 5, from.y, 'mouse')
    fire('pointermove', ...end, 'mouse')
    fire('pointerup', ...end, 'mouse')
    expect(controller.selected().map((a) => [a.voice, a.note])).toEqual([
      [3, 1],
      [3, 2],
      [3, 3],
      [3, 4],
    ])
  })
})

describe('the note under the pointer', () => {
  const event = (voice: VoiceNo, head: number, more: Partial<DrawnEvent> = {}): DrawnEvent => ({
    note: 1,
    voice,
    start: 0,
    ticks: 48,
    x: 100,
    mid: 106,
    box: { x: 100, y: 0, w: 12, h: 40 },
    rest: false,
    heads: [head],
    ...more,
  })
  const at = (events: DrawnEvent[], x: number, y: number, voice: VoiceNo) =>
    noteAt({ track: 'melody', top: 0, bottom: 40, events } as unknown as DrawnStaff, x, y, voice)

  it('of a unison is the edited voice’s, else the first', () => {
    const unison = [event(1, 20), event(2, 20), event(3, 20)]
    for (const voice of [1, 2, 3] as const)
      expect(at(unison, 106, 20, voice)?.drawn.voice).toBe(voice)
    expect(at(unison, 106, 20, 4)?.drawn.voice).toBe(1)
  })

  it('of a second between voices is the nearest, whichever is edited', () => {
    const second = [event(1, 20), event(3, 25)]
    for (const voice of [1, 3] as const) {
      expect(at(second, 106, 20, voice)?.drawn.voice).toBe(1)
      expect(at(second, 106, 25, voice)?.drawn.voice).toBe(3)
    }
  })

  it('on a stem that two voices share is the edited voice’s chord', () => {
    const stem = { x: 112, top: -20, bottom: 20 }
    const chords = [event(1, 10, { stem }), event(3, 20, { stem })]
    for (const voice of [1, 3] as const)
      expect(at(chords, 112, -10, voice)).toMatchObject({ stem: true, drawn: { voice } })
    // a head goes before a stem
    expect(at(chords, 110, 10, 3)).toMatchObject({ stem: false, drawn: { voice: 1 } })
    expect(at(chords, 200, 10, 3)).toBeUndefined()
  })
})
