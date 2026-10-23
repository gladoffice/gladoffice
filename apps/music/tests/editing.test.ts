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
      view: 'melody',
      onView: () => {},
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
  const button = host.querySelector<HTMLButtonElement>('[title="32nd note (2)"]')!
  flushSync(() => button.click())
  expect(selected().dur).toEqual({ base: 32 })
  await unmount(app)
  player.dispose()
})
