// SPDX-License-Identifier: Apache-2.0
// The side panel's controls, each checked by the score it saves (docs/spec/music.md,
// Panel): track settings, the master chain, the song's settings, sections and the form.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { MusicRenderer, renderScore, type MusicDoc } from '@gladoffice/music-core'
import { en } from '../src/strings'
import { open, setup, song } from './harness'
import { entries, pick } from './select-helpers'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setup()

/**
 * The player's renderer (render-worker.ts): one instance that patches its last render
 * after a mix change. `expected` renders a document afresh, for comparison.
 */
const player = () => {
  const renderer = new MusicRenderer()
  return (doc: MusicDoc) => renderer.update(doc)
}
const expected = (doc: MusicDoc) => renderScore(doc)
const peak = (samples: Float32Array) => samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const maxDiff = (a: Float32Array, b: Float32Array) => {
  let max = Math.abs(a.length - b.length)
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    max = Math.max(max, Math.abs(a[i]! - b[i]!))
  return max
}

it.each(['song', 'mixer', 'title', 'track', 'chord', 'lyric', 'version'])(
  'leaving the %s fields untouched preserves the saved score',
  async (part) => {
    const doc = song()
    doc.meta.title = 'Evening '
    doc.meta.authors = [
      { name: 'Lee, Ann', role: 'composer' },
      { name: 'Jo', role: 'lyricist' },
    ]
    const track = doc.tracks.find((t) => t.id === 'melody')!
    track.name = 'Voice '
    track.mix.pan = 0.123
    const bar = doc.sections[0]!.bars[0]!
    bar.chords = [{ beat: 1, symbol: 'Dm7' }]
    doc.lyrics = { default: 'en', versions: { en: { lang: 'en', name: 'Chorus ' } } }
    bar.notes.melody![0]!.lyric = [{ version: 'en', text: 'rain', syllabic: 'end', extend: true }]
    const ui = await open(doc)
    const find = (selector: string) => ui.host.querySelector<HTMLInputElement>(selector)!
    const visit = (...fields: HTMLElement[]) => {
      for (const field of fields) {
        field.focus()
        field.blur()
        flushSync()
      }
    }
    if (part === 'song') {
      ui.tab(en.song)
      visit(
        ...[en.title, en.composer, en.key, en.timeSignature].map((name) => ui.field(name)),
        find('.music-tempo input'),
      )
    } else if (part === 'mixer') {
      visit(...ui.row('melody', true).querySelectorAll<HTMLElement>('input, [role=combobox]'))
    } else if (part === 'title' || part === 'track') {
      const title = part === 'title'
      find(title ? '.music-title' : '[data-track="melody"] .music-track-name').dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true }),
      )
      flushSync()
      visit(find(title ? '.music-title-field' : '.music-track-name-input'))
    } else if (part === 'version') {
      ui.tab(en.marks)
      pick(ui.host.querySelector<HTMLButtonElement>('.music-lyric-versions')!, ':rename')
      ui.host.querySelector<HTMLFormElement>('.music-lyric-version-form')!.requestSubmit()
      flushSync()
    } else {
      ui.surface().focus()
      ui.key('ArrowRight')
      ui.key(part === 'chord' ? 'k' : 'l')
      if (part === 'chord') {
        expect(find('.music-popover input').value).toBe('Dm7')
        ui.host.querySelector<HTMLFormElement>('.music-popover form')!.requestSubmit()
      } else {
        await vi.waitFor(() => expect(find('.music-lyric-field')).toBeTruthy())
        const field = find('.music-lyric-field')
        expect(field.value).toBe('rain')
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      }
      flushSync()
    }
    expect(await ui.handle.save()).toMatchObject({ rev: 0, bytes: ui.ctx.file!.bytes })
    ui.handle.dispose()
  },
)

describe('music panel: track settings', () => {
  it('the Instrument choice sets the track’s sound, one undo step', async () => {
    const ui = await open()
    const select = ui
      .row('melody')
      .querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${en.instrument}"]`)!
    const other = entries(select).find((o) => o.value && o.value !== select.value)!.value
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
    ui.change(ui.field<HTMLButtonElement>(en.arpRate, ui.row('arp', true)), '16')
    const arp = (await ui.saved()).tracks.find((t) => t.id === 'arp')!
    expect(arp.pattern).toMatchObject({ role: 'arp', rate: 16 })
    ui.change(ui.field(en.register, ui.row('pad', true)), '48')
    expect((await ui.saved()).tracks.find((t) => t.id === 'pad')!.pattern).toMatchObject({
      low: 48,
    })
  })

  it('an emptied or impossible lowest note is put back and writes nothing', async () => {
    const ui = await open()
    const before = await ui.saved()
    const low = ui.field(en.register, ui.row('pad', true))
    const was = low.value
    for (const typed of ['', '128', '5']) {
      ui.change(low, typed)
      expect(low.value).toBe(was)
    }
    expect(await ui.saved()).toEqual(before)
  })

  it('with a section in Mix for, speed and lowest note are that section’s, and ↺ takes them back', async () => {
    const ui = await open()
    const before = await ui.saved()
    const { id } = before.sections[0]!
    const arp = ui.row('arp', true)
    const scope = ui.host.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${en.mixFor}"]`,
    )!
    const reset = () =>
      [...arp.querySelectorAll('button')].find((b) => b.textContent!.includes(en.likeWholeSong))
    ui.change(scope, id)
    expect(reset()).toBeUndefined()
    ui.change(ui.field<HTMLButtonElement>(en.arpRate, arp), '16')
    ui.change(ui.field(en.register, arp), '72')
    let saved = await ui.saved()
    expect(saved.tracks).toEqual(before.tracks)
    const own = { ...before.tracks.find((t) => t.id === 'arp')!.pattern, rate: 16, low: 72 }
    expect(saved.sections[0]!.patterns).toEqual({ arp: own })
    // the whole song's own values, untouched
    ui.change(scope, '')
    expect(reset()).toBeUndefined()
    expect(ui.field(en.register, arp).value).not.toBe('72')
    ui.change(scope, id)
    expect(ui.field(en.register, arp).value).toBe('72')
    flushSync(() => reset()!.click())
    saved = await ui.saved()
    expect(saved).toEqual(before)
    await ui.handle.undo!()
    expect((await ui.saved()).sections[0]!.patterns).toEqual({ arp: own })
  })

  it('the reverb send changes the rendered sound and one undo step takes it back', async () => {
    const ui = await open()
    const before = await ui.saved()
    const pad = (doc: MusicDoc) => doc.tracks.find((t) => t.id === 'pad')!.mix.reverbSend
    expect(pad(before)).toBeGreaterThan(0)
    ui.change(ui.field(en.reverbSend, ui.row('pad', true)), '0')
    const dry = await ui.saved()
    expect(pad(dry)).toBe(0)
    // the pad's wet signal is gone from the render, the rest is as before
    const render = player()
    const wet = render(before)
    const drier = render(dry)
    expect(maxDiff(drier.left, wet.left)).toBeGreaterThan(1e-4)
    const noSend = structuredClone(before)
    noSend.tracks.find((t) => t.id === 'pad')!.mix.reverbSend = 0
    expect(maxDiff(drier.left, expected(noSend).left)).toBeLessThan(1e-6)
    await ui.handle.undo!()
    const undone = await ui.saved()
    expect(pad(undone)).toBe(pad(before))
    expect(maxDiff(render(undone).left, wet.left)).toBeLessThan(1e-6)
  })

  it('Mute and Solo silence tracks in the rendered sound, one undo step each', async () => {
    const ui = await open()
    const before = await ui.saved()
    const button = (track: string, label: string) =>
      ui.row(track).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
    const render = player()
    const full = render(before)
    expect(peak(full.left)).toBeGreaterThan(1e-3)
    // Solo on the kick: the render is the song with every other track muted
    flushSync(() => button('kick', en.solo).click())
    const soloed = await ui.saved()
    const kickOnly = structuredClone(before)
    for (const t of kickOnly.tracks) if (t.id !== 'kick') t.mix.mute = true
    const soloSound = render(soloed)
    expect(peak(soloSound.left)).toBeGreaterThan(1e-3)
    expect(maxDiff(soloSound.left, expected(kickOnly).left)).toBeLessThan(1e-6)
    expect(maxDiff(soloSound.left, full.left)).toBeGreaterThan(1e-4)
    await ui.handle.undo!()
    expect((await ui.saved()).tracks.some((t) => t.mix.solo)).toBe(false)
    expect(maxDiff(render(await ui.saved()).left, full.left)).toBeLessThan(1e-6)
    // Mute on every track: silence; one undo brings the last track back alone
    const ids = before.tracks.map((t) => t.id)
    for (const id of ids) flushSync(() => button(id, en.mute).click())
    const muted = await ui.saved()
    expect(muted.tracks.every((t) => t.mix.mute)).toBe(true)
    // silence: the patched render keeps only float residue, below -100 dBFS
    expect(peak(render(muted).left)).toBeLessThan(1e-5)
    expect(peak(expected(muted).left)).toBe(0)
    await ui.handle.undo!()
    const one = await ui.saved()
    expect(one.tracks.filter((t) => !t.mix.mute).map((t) => t.id)).toEqual([ids.at(-1)])
    expect(button(ids.at(-1)!, en.mute).getAttribute('aria-pressed')).toBe('false')
    expect(peak(render(one).left)).toBeGreaterThan(1e-3)
  })

  it('a drum grid step turns on and, pressed on, off', async () => {
    const ui = await open()
    ui.row('kick')
    flushSync(() =>
      [...ui.host.querySelectorAll<HTMLButtonElement>('.music-disclosure')]
        .find((b) => b.textContent === en.drumGrid)!
        .click(),
    )
    await vi.waitFor(() => expect(ui.host.querySelector('.music-drum-row')).not.toBeNull(), 15_000)
    const steps = () =>
      ui.host.querySelector('.music-drum-row')!.querySelectorAll<HTMLButtonElement>('.music-step')
    const before = (await ui.saved()).tracks.find((t) => t.id === 'kick')!.pattern
    const off = [...steps()].findIndex((b) => b.getAttribute('aria-pressed') === 'false')
    flushSync(() => steps()[off]!.click())
    const after = (await ui.saved()).tracks.find((t) => t.id === 'kick')!.pattern
    expect(after?.role === 'drums' && after.steps[off]).toBeGreaterThan(0)
    expect(steps()[off]!.getAttribute('aria-pressed')).toBe('true')
    // loud, soft, off
    flushSync(() => steps()[off]!.click())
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
    ui.change(ui.field<HTMLButtonElement>(en.key), 'G major')
    const doc = await ui.saved()
    expect(doc.meta).toMatchObject({
      title: 'Evening',
      authors: [{ name: 'A. Writer', role: 'composer' }],
    })
    expect(doc.global.key).toBe('G major')
  })

  it("the Song tab's composer field edits the composer authors and keeps the others", async () => {
    const start = song()
    start.meta.authors = [
      { name: 'Old Composer', role: 'composer' },
      { name: 'Lyra', role: 'lyricist' },
    ]
    const ui = await open(start)
    ui.tab(en.song)
    expect(ui.field<HTMLInputElement>(en.composer).value).toBe('Old Composer')
    ui.change(ui.field(en.composer), 'Ann; Bo ')
    const doc = await ui.saved()
    expect(doc.meta.authors).toEqual([
      { name: 'Ann', role: 'composer' },
      { name: 'Bo', role: 'composer' },
      { name: 'Lyra', role: 'lyricist' },
    ])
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
    const add = ui.host.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${en.addToForm}"]`,
    )!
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

it('Move track down keeps the focus on the button of the track it moved', async () => {
  const ui = await open()
  const before = (await ui.saved()).tracks.map((t) => t.id)
  const id = before[0]!
  const down = () =>
    ui.row(id).querySelector<HTMLButtonElement>('[data-command="music.track.moveDown"]')
  if (!down())
    flushSync(() => ui.row(id).querySelector<HTMLButtonElement>('[aria-expanded]')!.click())
  const button = down()!
  button.focus()
  flushSync(() => button.click())
  await Promise.resolve()
  expect((await ui.saved()).tracks.map((t) => t.id).indexOf(id)).toBe(1)
  expect(document.activeElement).toBe(down())
})

it('Delete track hands the keyboard focus to the next track', async () => {
  const ui = await open()
  const [first, second] = (await ui.saved()).tracks.map((t) => t.id)
  const remove = () =>
    ui.row(first!).querySelector<HTMLButtonElement>('[data-command="music.track.delete"]')
  if (!remove())
    flushSync(() => ui.row(first!).querySelector<HTMLButtonElement>('[aria-expanded]')!.click())
  const button = remove()!
  button.focus()
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  flushSync(() => button.click())
  await new Promise((resolve) => setTimeout(resolve))
  expect(ui.row(second!).contains(document.activeElement)).toBe(true)
})
