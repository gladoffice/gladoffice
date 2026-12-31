// SPDX-License-Identifier: Apache-2.0
// A `.gladsound` in the editor (docs/spec/sound-effects.md, In the Audio editor).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { isGladaudioPackage } from '@gladoffice/platform/zip-head'
import type { OfficeFile } from '@gladoffice/platform'
import { click, controls, open, pickNext, ramp, setup, soundFile, ui } from './harness'

setup()

const SOUND = {
  format: 'gladsound',
  schema: 1,
  meta: { title: 'Blip' },
  glow: 2,
  layers: [{ recipe: 'tone', params: { freq: 700, decay: 0.03 } }],
}
const file = (value: object = SOUND): OfficeFile => ({
  id: 'blip',
  name: 'blip.gladsound',
  bytes: new TextEncoder().encode(JSON.stringify(value)),
  mimeType: 'application/vnd.gladoffice.sound+json',
  lastModified: 1,
})
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))
const panel = async () => vi.waitFor(() => expect(controls('layer.at').length).toBeGreaterThan(0))
const ids = () => ui.handle!.saveFormats!().map((f) => (f.export ? `${f.id} (copy)` : f.id))

async function type(command: string, value: string, index = 0) {
  const field = controls<HTMLInputElement>(command)[index]!
  field.focus()
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  flushSync()
}

it('a gladsound opens, is changed in its layers and is saved as itself', async () => {
  await open(file())
  await panel()
  expect(controls<HTMLInputElement>('layer.freq')[0]!.value).toBe('700')
  await type('layer.freq', '900')
  await type('layer.at', '0.2')
  controls('layer.remove')[0]!.closest('section')!.querySelector<HTMLElement>('.au-button')!.click()
  flushSync()
  click('layer.add.tick')
  expect(controls('layer.remove')).toHaveLength(2)

  const saved = await ui.handle!.save()
  expect(saved.name).toBe('blip.gladsound')
  expect(json(saved.bytes)).toEqual({
    ...SOUND,
    layers: [{ recipe: 'tone', at: 0.2, params: { freq: 900, decay: 0.03 } }, { recipe: 'tick' }],
  })
  ui.handle!.saved!({ ...file(), bytes: saved.bytes })
  // clean: the next Save hands the file back as it is
  expect((await ui.handle!.save()).bytes).toBe(saved.bytes)

  ui.handle!.undo!()
  flushSync()
  expect(controls('layer.remove')).toHaveLength(1)
  controls('layer.at')[0]!.focus()
  const copy = await ui.handle!.save({ background: true })
  expect(copy.name).toBe('blip.gladsound')
  expect(json(copy.bytes).layers).toHaveLength(1)
})

it('with more than the sound in it Save asks for another format', async () => {
  const ctx = await open(file())
  await panel()
  expect(ids()).toContain('gladsound')
  expect(ids()).toContain('wav (copy)')
  click('toolbar.addTrack')
  expect(ids()).not.toContain('gladsound')
  await expect(ui.handle!.save()).rejects.toThrow('another format')
  await vi.waitFor(() => expect(ctx.request).toHaveBeenCalledWith('save-as'))
  const copy = await ui.handle!.save({ background: true })
  expect(isGladaudioPackage(copy.bytes)).toBe(true)
})

it('a gladsound imported into a sound is kept: a WAV is a copy, the recovery copy a project', async () => {
  await open(soundFile([ramp(1), ramp(1)]))
  pickNext(new File([JSON.stringify(SOUND)], 'blip.gladsound'))
  click('toolbar.importAudio')
  await vi.waitFor(() => expect(controls('track.remove')).toHaveLength(2))
  controls('track.remove')[0]!.click()
  await vi.waitFor(() => expect(controls('track.remove')).toHaveLength(1))
  expect(ids()).toContain('wav (copy)')
  const copy = await ui.handle!.save({ background: true })
  expect(isGladaudioPackage(copy.bytes)).toBe(true)
})

it('a layer of a recipe this version does not know shows and stays', async () => {
  await open(file({ ...SOUND, layers: [...SOUND.layers, { recipe: 'later', at: 1 }] }))
  await panel()
  expect(ui.host.querySelector('.au-layers')!.textContent).toContain('2. later')
  await type('layer.at', '0.5', 1)
  const saved = await ui.handle!.save()
  expect(json(saved.bytes).layers[1]).toEqual({ recipe: 'later', at: 0.5 })
})
