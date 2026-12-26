// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video clip's settings in its bar's menu (docs/spec/video.md, 11): Mute, Volume, Fade in,
// Fade out and Loop, each one undo step.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { readGlad, writeGlad } from '../../export/glad-package'
import { serializeDoc } from '../../export/gladoffice-file'
import DocumentPropertiesDialog from '../dialogs/DocumentPropertiesDialog.svelte'
import { ui } from '../uiState.svelte'
import CaptionRow from './CaptionRow.svelte'
import CaptionStyle from './CaptionStyle.svelte'
import KeyframePopover from './KeyframePopover.svelte'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import type { MediaElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { clipSettings } from '../../video/model'
import ClipFields from './ClipFields.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))

afterEach(() => document.body.replaceChildren())

function video() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 6000
  doc.pages[0]!.elements = [
    {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
      id: 'clip',
      time: { start: 0, end: 6000 },
    },
  ]
  return doc
}

function open() {
  editor.loadDoc(video())
  const clip = () => editor.page.elements[0] as MediaElement
  const view = render(ClipFields, { el: clip(), full: true })
  flushSync()
  const q = <T extends HTMLElement>(sel: string) => view.container.querySelector<T>(sel)!
  return { view, clip, q }
}

it.each(['clip', 'caption', 'properties', 'keyframe'])(
  'untouched video %s fields keep the saved document and undo history',
  async (part) => {
    const doc = video()
    doc.info = { keywords: ['June, 2025', 'one; two'], authors: [{ name: 'Ann', role: 'artist' }] }
    doc.captions = {
      cues: [{ id: 'a', text: 'Line one\nLine two', start: 123, end: 2045 }],
      style: { size: 0.05326 },
    }
    const media = doc.pages[0]!.elements[0] as MediaElement
    const kf = JSON.stringify([
      { offset: 0, x: 2.34567, inset: [0, 1.23456, 0, 0] },
      { offset: 1, x: 10 },
    ])
    media.clip = { fadeIn: 124, fadeOut: 456, rate: 1.123 }
    media.volume = 0.735
    media.animations = [
      {
        effect: 'keyframes',
        trigger: 'auto',
        order: 0,
        delay: 0,
        at: 0,
        duration: 1000,
        params: { kf },
      },
    ]
    editor.loadDoc(await readGlad(await writeGlad(doc)))
    const before = serializeDoc(editor.doc)
    const steps = editor.past.length
    if (part === 'clip')
      render(ClipFields, { el: editor.page.elements[0] as MediaElement, full: true })
    else if (part === 'caption') {
      render(CaptionStyle)
      const row = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [6000] })
      await fireEvent.dblClick(row.container.querySelector('[data-cue="a"]')!)
    } else if (part === 'properties') {
      ui.dialog = 'document-properties'
      render(DocumentPropertiesDialog)
    } else {
      render(KeyframePopover, {
        kfRef: { id: media.id, index: 0, key: 0 },
        x: 0,
        y: 0,
        onClose: vi.fn(),
        onMoved: vi.fn(),
      })
    }
    await vi.dynamicImportSettled()
    const fields = document.querySelectorAll<HTMLElement>('input,textarea')
    expect(fields.length).toBeGreaterThan(0)
    for (const field of fields) {
      field.focus()
      await fireEvent.keyDown(field, { key: 'Enter' })
      field.blur()
    }
    if (part === 'properties')
      await fireEvent.click(document.querySelector('[data-document-properties-ok]')!)
    expect(serializeDoc(editor.doc)).toBe(before)
    expect(editor.past).toHaveLength(steps)
  },
)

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
