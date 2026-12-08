// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video clip's settings in its bar's menu (docs/spec/video.md, 11): Mute, Volume, Fade in,
// Fade out and Loop, each one undo step.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import type { MediaElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { clipSettings } from '../../video/model'
import ClipFields from './ClipFields.svelte'

afterEach(() => document.body.replaceChildren())

function open() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 6000
  doc.pages[0]!.elements = [
    {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
      id: 'clip',
      time: { start: 0, end: 6000 },
    },
  ]
  editor.loadDoc(doc)
  const clip = () => editor.page.elements[0] as MediaElement
  const view = render(ClipFields, { el: clip(), full: true })
  flushSync()
  const q = <T extends HTMLElement>(sel: string) => view.container.querySelector<T>(sel)!
  return { view, clip, q }
}

it('Mute mutes the clip and unchecking it unmutes, one undo step each', async () => {
  const { view, clip, q } = open()
  const mute = q<HTMLInputElement>('[data-clip-mute]')
  const steps = editor.past.length
  mute.checked = true
  await fireEvent.change(mute)
  expect(clipSettings(clip()).muted).toBe(true)
  expect(editor.past.length).toBe(steps + 1)
  mute.checked = false
  await fireEvent.change(mute)
  expect(clipSettings(clip()).muted).toBe(false)
  editor.undo()
  expect(clipSettings(clip()).muted).toBe(true)
  view.unmount()
})

it('Volume sets the clip volume from 0 to 100 %, 100 % storing none', async () => {
  const { view, clip, q } = open()
  const volume = q<HTMLInputElement>('input[aria-label="Volume"]')
  volume.value = '35'
  await fireEvent.change(volume)
  expect(clip().volume).toBeCloseTo(0.35)
  volume.value = '100'
  await fireEvent.change(volume)
  expect(clip().volume).toBeUndefined()
  view.unmount()
})

it('Fade in and Fade out are seconds stored as ms; 0 removes the fade', async () => {
  const { view, clip, q } = open()
  const fadeIn = q<HTMLInputElement>('[data-clip-fade-in]')
  const fadeOut = q<HTMLInputElement>('[data-clip-fade-out]')
  // seconds, shown inside each field (docs/spec/shell.md, Units inside number fields)
  for (const input of [fadeIn, fadeOut])
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('s')
  fadeIn.value = '1.5'
  await fireEvent.change(fadeIn)
  fadeOut.value = '0.4'
  await fireEvent.change(fadeOut)
  expect([clipSettings(clip()).fadeIn, clipSettings(clip()).fadeOut]).toEqual([1500, 400])
  fadeIn.value = '0'
  await fireEvent.change(fadeIn)
  expect(clipSettings(clip()).fadeIn).toBe(0)
  expect(clipSettings(clip()).fadeOut).toBe(400)
  // a typed unit converts to seconds; text that is no time changes nothing
  fadeIn.value = '500ms'
  await fireEvent.change(fadeIn)
  expect(clipSettings(clip()).fadeIn).toBe(500)
  fadeIn.value = '2 furlongs'
  await fireEvent.change(fadeIn)
  expect(clipSettings(clip()).fadeIn).toBe(500)
  expect(fadeIn.value).toBe('0.5')
  // the arrows step by the field's step
  await fireEvent.keyDown(fadeOut, { key: 'ArrowUp' })
  expect(clipSettings(clip()).fadeOut).toBe(500)
  view.unmount()
})

it('Loop turns looping on and off', async () => {
  const { view, clip, q } = open()
  const loop = [
    ...view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ].find((i) => i.parentElement?.textContent?.includes('Loop'))!
  expect(q('[data-clip-fields]')).toBeTruthy()
  loop.checked = true
  await fireEvent.change(loop)
  expect(clip().loop).toBe(true)
  loop.checked = false
  await fireEvent.change(loop)
  expect(clip().loop).toBeUndefined()
  // each change is one undo step
  editor.undo()
  expect(clip().loop).toBe(true)
  editor.undo()
  expect(clip().loop).toBeUndefined()
  view.unmount()
})
