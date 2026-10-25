// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { newScore } from '@gladoffice/music-core'
import MusicEditor from '../src/MusicEditor.svelte'
import { MusicController } from '../src/controller.svelte'
import { Player } from '../src/player.svelte'
import { en } from '../src/strings'

afterEach(() => document.body.replaceChildren())
it('music editor edits 64ths, 32nds and dotted 16ths with MuseScore keys', async () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [
    { pitch: 60, dur: { base: 1 } },
    { pitch: 48, dur: { base: 1 }, voice: 2 },
  ]
  const controller = new MusicController(doc),
    player = new Player()
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(MusicEditor, {
    target: host,
    props: {
      controller,
      player,
      strings: en,
      lang: 'en',
      accompaniment: true,
      onAccompaniment: () => {},
      onOpen: () => {},
      onSave: () => {},
      onSaveAs: () => {},
      onExport: async () => {},
      onImport: async () => {},
      audioFormats: [],
      onOpenExample: async () => {},
    },
  })
  flushSync(() => controller.select({ section: 'a', bar: 1, note: 1 }))
  const press = (key: string) =>
    flushSync(() =>
      host
        .querySelector('.gladoffice-music')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
    )
  const selected = () => controller.event({ section: 'a', bar: 1, note: 1 })!
  press('1')
  expect(selected().dur).toEqual({ base: 64 })
  press('.')
  expect(selected().dur).toEqual({ base: 64 })
  expect(host.textContent).toContain('A 64th note cannot be dotted')
  press('2')
  press('.')
  expect(selected().dur).toEqual({ base: 32, dots: 1 })
  press('3')
  press('.')
  expect(selected().dur).toEqual({ base: 16, dots: 1 })
  press('ArrowUp')
  expect(selected().pitch).toBe(62)
  expect(controller.doc.sections[0]!.bars[0]!.notes.melody!.find((e) => e.voice === 2)?.pitch).toBe(
    48,
  )
  // the 32nd sits in the palette's overflow
  flushSync(() => host.querySelector<HTMLButtonElement>('[aria-label="Shorter notes"]')!.click())
  const button = host.querySelector<HTMLButtonElement>('[title="32nd note (2)"]')!
  flushSync(() => button.click())
  expect(selected().dur).toEqual({ base: 32 })
  await unmount(app)
  player.dispose()
})

it('music marks tab edits the selection through undoable ops', async () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [
    { pitch: 60, dur: { base: 4 } },
    { pitch: 62, dur: { base: 4 } },
    { pitch: 64, dur: { base: 4 } },
    { pitch: 65, dur: { base: 4 } },
  ]
  const controller = new MusicController(doc),
    player = new Player()
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(MusicEditor, {
    target: host,
    props: {
      controller,
      player,
      strings: en,
      lang: 'en',
      accompaniment: true,
      onAccompaniment: () => {},
      onOpen: () => {},
      onSave: () => {},
      onSaveAs: () => {},
      onExport: async () => {},
      onImport: async () => {},
      audioFormats: [],
      onOpenExample: async () => {},
    },
  })
  const event = (note: number) => controller.event({ section: 'a', bar: 1, note })!
  const press = (key: string) =>
    flushSync(() =>
      host
        .querySelector('.gladoffice-music')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
    )
  // the toolbar's Marks button opens the panel's Marks tab
  flushSync(() =>
    host.querySelector<HTMLButtonElement>('.music-toolbar button[aria-label="Marks"]')!.click(),
  )
  const marks = host.querySelector('.music-marks')!
  expect(marks.textContent).toContain('Select notes in the Melody score')
  expect(marks.querySelector<HTMLSelectElement>('select')!.disabled).toBe(true)

  flushSync(() => controller.select({ section: 'a', bar: 1, note: 1 }))
  press('s')
  expect(host.textContent).toContain('Select two or more notes to add a slur.')
  flushSync(() => controller.select({ section: 'a', bar: 1, note: 3 }, true))
  press('s')
  expect(event(1).slur).toEqual({ start: [1] })
  expect(event(3).slur).toEqual({ end: [1] })
  press('<')
  expect(event(1).hairpin).toBe('cresc')
  expect(event(3).hairpin).toBe('end')

  const choose = (label: string, value: string) => {
    const select = [...marks.querySelectorAll('label')]
      .find((l) => l.querySelector('span')?.textContent === label)!
      .querySelector('select')!
    select.value = value
    flushSync(() => select.dispatchEvent(new Event('change', { bubbles: true })))
    return select
  }
  choose('Ornament', 'trill')
  expect([event(1).orn?.type, event(2).orn?.type, event(3).orn?.type]).toEqual([
    'trill',
    'trill',
    'trill',
  ])
  choose('pizz. / arco', 'pizz')
  expect(event(1).tech).toBe('pizz')
  expect(event(2).tech).toBeUndefined()
  const chip = [...marks.querySelectorAll<HTMLButtonElement>('.music-chip-button')].find(
    (b) => b.textContent === 'dolce',
  )!
  flushSync(() => chip.click())
  expect(event(1).words).toEqual(['dolce'])
  // the controls show the first selected note's marks
  const ornament = [...marks.querySelectorAll('label')]
    .find((l) => l.querySelector('span')?.textContent === 'Ornament')!
    .querySelector('select')!
  expect(ornament.value).toBe('trill')

  // each change was one step: five undos take the marks back off
  for (let i = 0; i < 5; i++) flushSync(() => controller.undo())
  expect(event(1).slur).toBeUndefined()
  expect(event(1).hairpin).toBeUndefined()
  expect(event(1).orn).toBeUndefined()
  expect(event(1).tech).toBeUndefined()
  expect(event(1).words).toBeUndefined()
  expect(ornament.value).toBe('none')
  flushSync(() => controller.redo())
  expect(event(1).slur).toEqual({ start: [1] })
  await unmount(app)
  player.dispose()
})
