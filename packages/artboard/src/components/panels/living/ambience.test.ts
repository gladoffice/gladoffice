// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The sound of a page with a living picture (docs/spec/living-photo.md, 4.5): the panel's row,
// its undo steps, and the loop as the exports carry it.
import { cleanup, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { presetLayers } from '@gladoffice/living-photo'
import { sfxSamples } from '@gladoffice/music-core/sfx'
import { effectsOf, setEffects } from '../../../animation/effects'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument, createImage } from '../../../utils/factory'
import type { ArtboardDocument, ImageElement, MediaElement } from '../../../types'
import { exportHtml } from '../../../export/html/bundle'
import { framesIn, mixWindow, RATE } from '../../../export/video/audio-mix'
import { planAudio } from '../../../export/video/audio-plan'
import { readSources } from '../../../export/video/audio-read'
import { planVideo } from '../../../export/video/plan'
import { loopSoundOf } from '../../../sound/loop-sound'
import { ui } from '../../uiState.svelte'
import { stubBrowser } from '../../test-editor'
import { openLivingPanel } from '../living-open'
import { AMBIENCE, setAmbience } from './ambience'
import { removeLiving } from './edit'
import { exportLivingPicture } from './export-picture'
import LivingPanel from './LivingPanel.svelte'
import { pick, rows, shown } from '../../../../tests/select'

vi.hoisted(() => {
  ;(globalThis as { __GLADOFFICE_FEATURE_LIVING__?: string }).__GLADOFFICE_FEATURE_LIVING__ = 'on'
})
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))

const picture = (id: string): ImageElement => ({
  ...createImage({ id, src: 'data:image/png;base64,cGhvdG8=', width: 400, height: 300 }),
  living: { v: 1, seed: 7, layers: presetLayers('sea') },
  animation: { effect: 'living-photo', trigger: 'loop', duration: 15000, delay: 0, order: 0 },
})
function open(over: Partial<ArtboardDocument> = {}, ...ids: string[]) {
  const doc = { ...createDocument({ width: 800, height: 600 }), ...over }
  doc.pages[0]!.elements = ['p', ...ids].map(picture)
  editor.loadDoc(doc)
  editor.select(['p'])
}
const sound = () => editor.page.elements.find((el) => el.type === 'media') as MediaElement

beforeAll(stubBrowser)
afterEach(() => {
  cleanup()
  editor.activePanel = null
  ui.living = null
  ui.dialog = null
  ui.exportDoc = null
})

it('the Sound row is None at first, lists loops only, and a choice is one undo step', async () => {
  open()
  openLivingPanel('p')
  render(LivingPanel)
  flushSync()
  const row = document.querySelector('[data-living-panel] [data-sound]')!
  expect(shown(row)).toBe('None')
  expect(new Set(rows(row).map((r) => r.value))).toEqual(new Set(['', ...AMBIENCE]))
  pick(row, 'rain-loop')
  await vi.waitFor(() => expect(sound()).toBeDefined(), { timeout: 15_000 })
  flushSync()
  expect(sound()).toMatchObject({
    kind: 'audio',
    loop: true,
    animation: { effect: 'play', trigger: 'auto' },
  })
  expect(loopSoundOf(sound())).toBe('rain-loop')
  expect(row.closest('[data-sound-picker]')!.querySelector('[data-sound-preview]')).not.toBeNull()
  editor.undo()
  expect(editor.page.elements.map((el) => el.id)).toEqual(['p'])
})

it('a second choice takes the first one’s place and keeps its volume; None removes it', async () => {
  open()
  await setAmbience('p', 'rain-loop')
  editor.updateElements([sound().id], (el) => void ((el as MediaElement).volume = 0.4))
  const x = sound().x
  await setAmbience('p', 'waves-loop')
  expect(editor.page.elements).toHaveLength(2)
  expect(loopSoundOf(sound())).toBe('waves-loop')
  expect(sound()).toMatchObject({ x, volume: 0.4 })
  await setAmbience('p', undefined)
  expect(sound()).toBeUndefined()
})

it('it starts with the page, before an entrance that waits', async () => {
  open()
  editor.updateElements(['p'], (el) => {
    const fade = { effect: 'fade', trigger: 'auto', duration: 500, delay: 2000, order: 1 } as const
    setEffects(el, [...effectsOf(el), fade])
  })
  await setAmbience('p', 'rain-loop')
  const planned = planAudio(editor.doc, planVideo(editor.doc, { perPage: 5000 }))
  expect(planned).toMatchObject([{ src: 'rain-loop', start: 0 }])
})

it('a choice that comes late is dropped: a newer one, or no living picture any more', async () => {
  open()
  await Promise.all([setAmbience('p', 'rain-loop'), setAmbience('p', 'wind-loop')])
  expect(editor.page.elements).toHaveLength(2)
  expect(loopSoundOf(sound())).toBe('wind-loop')
  open()
  const late = setAmbience('p', 'rain-loop')
  removeLiving('p')
  await late
  expect(sound()).toBeUndefined()
})

it('Remove Living Photo takes the sound with the page’s last living picture, in one step', async () => {
  open({}, 'q')
  await setAmbience('p', 'rain-loop')
  removeLiving('q')
  expect(sound()).toBeDefined()
  removeLiving('p')
  expect(sound()).toBeUndefined()
  editor.undo()
  expect(sound()).toBeDefined()
  expect((editor.page.elements[0] as ImageElement).living).toBeDefined()
})

it('a video document has no Sound row', () => {
  open({ kind: 'video' })
  openLivingPanel('p')
  render(LivingPanel)
  flushSync()
  expect(document.querySelector('[data-living-panel]')).not.toBeNull()
  expect(document.querySelector('[data-living-panel] [data-sound]')).toBeNull()
})

it('a video export repeats the loop’s own samples: no join is louder than the sound itself', async () => {
  open()
  await setAmbience('p', 'rain-loop')
  exportLivingPicture('p', 2)
  const doc = ui.exportDoc!
  const planned = planAudio(doc, planVideo(doc, { perPage: 5000 }))
  expect(planned).toMatchObject([{ src: 'rain-loop', start: 0, duration: 30_000, loop: true }])
  const decode = vi.fn()
  const { sources } = await readSources(planned, { decode, sfx: sfxSamples })
  // the file at 22,050 Hz is never decoded and resampled, which would bend its ends
  expect(decode).not.toHaveBeenCalled()
  const total = framesIn(30_000)
  const [mix] = mixWindow(planned, sources, 0, total, total, 1, false)
  const loop = await sfxSamples('rain-loop', RATE)
  const steps = Array.from({ length: loop.length - 1 }, (_, i) =>
    Math.abs(loop[i + 1]! - loop[i]!),
  ).sort((a, b) => a - b)
  const usual = steps[Math.floor(steps.length * 0.99)]!
  const joins = [1, 2, 3].map((k) => k * loop.length)
  expect(joins.at(-1)).toBeLessThan(total)
  for (const at of joins) {
    expect(Math.abs(mix[at]! - mix[at - 1]!)).toBeLessThan(1.5 * usual)
    // sample for sample the loop again
    expect(mix[at]).toBeCloseTo(loop[0]!, 6)
    expect(mix[at - 1]).toBeCloseTo(loop.at(-1)!, 6)
  }
})

it('an exported page repeats it without the browser’s gap; one without it carries no script', async () => {
  open()
  const page = async () => (await exportHtml(editor.doc, 'deck')).text()
  expect(await page()).not.toContain('data-seamless')
  await setAmbience('p', 'rain-loop')
  const html = await page()
  expect(html).toContain('data-seamless')
  expect(html).toContain('createMediaElementSource')
})
