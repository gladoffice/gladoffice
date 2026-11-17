// SPDX-License-Identifier: Apache-2.0
// The side panel's controls, each checked by the score it saves (docs/spec/music.md,
// Panel): track settings, the master chain, the song's settings, sections and the form.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { en } from '../src/strings'
import { open, setup, song } from './harness'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setup()

describe('music panel: track settings', () => {
  it('the Instrument choice sets the track’s sound, one undo step', async () => {
    const ui = await open()
    const select = ui
      .row('melody')
      .querySelector<HTMLSelectElement>(`select[aria-label="${en.instrument}"]`)!
    const other = [...select.options].find((o) => o.value && o.value !== select.value)!.value
    ui.change(select, other)
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.instrument.preset).toBe(other)
    await ui.handle.undo!()
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.instrument.preset).not.toBe(
      other,
    )
  })

  it('Solo silences the other tracks in the saved mix', async () => {
    const ui = await open()
    flushSync(() =>
      ui.row('melody').querySelector<HTMLButtonElement>(`button[aria-label="${en.solo}"]`)!.click(),
    )
    const melody = (await ui.saved()).tracks.find((t) => t.id === 'melody')!
    expect(melody.mix.solo).toBe(true)
    expect(
      ui
        .row('melody')
        .querySelector(`button[aria-label="${en.solo}"]`)!
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('the reverb send, the arpeggio speed and the lowest note write the track', async () => {
    const ui = await open()
    ui.change(ui.field(en.reverbSend, ui.row('pad', true)), '0.6')
    expect((await ui.saved()).tracks.find((t) => t.id === 'pad')!.mix.reverbSend).toBeCloseTo(0.6)
    ui.change(ui.field<HTMLSelectElement>(en.arpRate, ui.row('arp', true)), '16')
    const arp = (await ui.saved()).tracks.find((t) => t.id === 'arp')!
    expect(arp.pattern).toMatchObject({ role: 'arp', rate: 16 })
    ui.change(ui.field(en.register, ui.row('pad', true)), '48')
    expect((await ui.saved()).tracks.find((t) => t.id === 'pad')!.pattern).toMatchObject({
      low: 48,
    })
  })

  it('a drum step button turns that step on and off', async () => {
    const ui = await open()
    const steps = () =>
      ui.row('kick', true).querySelectorAll<HTMLButtonElement>(`[aria-label="${en.steps}"] button`)
    const before = (await ui.saved()).tracks.find((t) => t.id === 'kick')!.pattern
    const off = [...steps()].findIndex((b) => b.getAttribute('aria-pressed') === 'false')
    flushSync(() => steps()[off]!.click())
    const after = (await ui.saved()).tracks.find((t) => t.id === 'kick')!.pattern
    expect(after?.role === 'drums' && after.steps[off]).toBeGreaterThan(0)
    expect(steps()[off]!.getAttribute('aria-pressed')).toBe('true')
    flushSync(() => steps()[off]!.click())
    expect((await ui.saved()).tracks.find((t) => t.id === 'kick')!.pattern).toEqual(before)
  })

  it('a Sound parameter writes the instrument’s parameter', async () => {
    const ui = await open()
    const melody = ui.row('melody', true)
    flushSync(() =>
      [...melody.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent === en.soundParameters)!
        .click(),
    )
    const slider = ui
      .row('melody')
      .querySelector<HTMLInputElement>('.music-field input[type="range"]:not([aria-label])')
    // the first slider after Reverb: the instrument's own parameters
    const params = [
      ...ui.row('melody').querySelectorAll<HTMLInputElement>('.music-field input[type="range"]'),
    ].slice(1)
    expect(slider).toBeTruthy()
    const input = params[0]!
    const value = String((Number(input.min) + Number(input.max)) / 2)
    ui.change(input, value)
    const params2 = (await ui.saved()).tracks.find((t) => t.id === 'melody')!.instrument.params
    expect(Object.values(params2 ?? {})).toContain(Number(value))
  })

  it('dragging a track by its grip onto another moves it there', async () => {
    const ui = await open()
    const order = async () => (await ui.saved()).tracks.map((t) => t.id)
    const before = await order()
    const grip = ui.row('kick').querySelector<HTMLElement>('.music-track-grip')!
    const data = { setData: () => {}, getData: () => 'kick' }
    const drag = (target: Element, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: data })
      target.dispatchEvent(event)
      flushSync()
    }
    drag(grip, 'dragstart')
    const head = ui.row('melody').querySelector('.music-track-head')!
    drag(head, 'dragover')
    drag(head, 'drop')
    const after = await order()
    expect(after.indexOf('kick')).toBe(0)
    expect(after.filter((id) => id !== 'kick')).toEqual(before.filter((id) => id !== 'kick'))
  })
})

describe('music panel: master', () => {
  it('the reverb sliders, drive, level and soft limiter write the master', async () => {
    const ui = await open()
    ui.tab(en.master)
    ui.change(ui.field(en.reverbDecay), '4')
    ui.change(ui.field(en.reverbWet), '0.4')
    ui.change(ui.field(en.drive), '3')
    ui.change(ui.field(en.gain), '-2')
    const limiter = ui.field(en.limiter)
    ui.change(limiter, !limiter.checked)
    const { master } = await ui.saved()
    expect(master.reverb).toMatchObject({ decay: 4, wet: 0.4 })
    expect(master).toMatchObject({ driveDb: 3, gainDb: -2, limiter: limiter.checked })
  })
})

describe('music panel: song', () => {
  it('Title, Composer and Key write the song', async () => {
    const ui = await open()
    ui.tab(en.song)
    ui.change(ui.field(en.title), 'Evening')
    ui.change(ui.field(en.composer), 'A. Writer')
    ui.change(ui.field<HTMLSelectElement>(en.key), 'G major')
    const doc = await ui.saved()
    expect(doc.meta).toMatchObject({ title: 'Evening', composer: 'A. Writer' })
    expect(doc.global.key).toBe('G major')
  })

  it('sections are renamed, duplicated, added and deleted, and the form follows', async () => {
    const doc = song()
    const ui = await open(doc)
    ui.tab(en.song)
    const id = doc.sections[0]!.id
    const names = () => [
      ...ui.host.querySelectorAll<HTMLInputElement>(`input[aria-label="${en.sectionName}"]`),
    ]
    ui.change(names()[0]!, 'Verse')
    expect((await ui.saved()).sections[0]!.name).toBe('Verse')
    // duplicate: a copy after it, appended to the form
    ui.click(en.duplicateSection)
    let saved = await ui.saved()
    expect(saved.sections.map((s) => s.name)).toEqual(['Verse', 'Verse'])
    expect(saved.form).toEqual([id, saved.sections[1]!.id])
    // add: a new section of empty bars from the last field
    const fresh = names().at(-1)!
    flushSync(() => {
      fresh.value = 'Bridge'
      fresh.dispatchEvent(new Event('input', { bubbles: true }))
    })
    flushSync(() => fresh.form!.requestSubmit())
    saved = await ui.saved()
    expect(saved.sections.map((s) => s.name)).toEqual(['Verse', 'Verse', 'Bridge'])
    const bridge = saved.sections[2]!.id
    expect(saved.form.at(-1)).toBe(bridge)
    // delete the copy: it leaves the sections and the form
    flushSync(() =>
      ui.host
        .querySelectorAll<HTMLButtonElement>(`button[title="${en.deleteSection}"]`)[1]!
        .click(),
    )
    saved = await ui.saved()
    expect(saved.sections.map((s) => s.id)).toEqual([id, bridge])
    expect(saved.form).toEqual([id, bridge])
  })

  it('the play order loses an entry with its × and gains one from Add a section…', async () => {
    const doc = song()
    doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'b', name: 'B' })
    const ui = await open(doc)
    ui.tab(en.song)
    const add = ui.host.querySelector<HTMLSelectElement>(`select[aria-label="${en.addToForm}"]`)!
    ui.change(add, 'b')
    expect((await ui.saved()).form).toEqual([doc.sections[0]!.id, 'b'])
    flushSync(() =>
      ui.host
        .querySelectorAll<HTMLButtonElement>(`button[title="${en.removeFromForm}"]`)[0]!
        .click(),
    )
    expect((await ui.saved()).form).toEqual(['b'])
  })
})
