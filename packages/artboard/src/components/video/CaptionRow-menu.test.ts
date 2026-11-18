// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Captions row's menu (docs/spec/video.md, 10): Export subtitles as .srt and .vtt,
// Caption style… and its controls (with what the caption then draws as), Remove all captions.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { CaptionCue } from '../../types'
import { createDocument } from '../../utils/factory'
import { captionLayout, captionStyle } from '../../video/captions'
import { overlays, type MenuItem } from '../overlays.svelte'
import CaptionRow from './CaptionRow.svelte'
import { timeline } from './state.svelte'

const saved = vi.hoisted(() => [] as { blob: Blob; name: string }[])
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    saveExport: vi.fn(async (blob: Blob, name: string) => void saved.push({ blob, name })),
  }),
}))

afterEach(() => {
  saved.length = 0
  document.body.replaceChildren()
})

const CUES: CaptionCue[] = [
  { id: 'a', start: 1000, end: 2500, text: 'Hello there' },
  { id: 'b', start: 3000, end: 4200, text: 'Second line' },
]

function row(cues: CaptionCue[] = CUES) {
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    name: 'Launch film',
    kind: 'video',
    ...(cues.length ? { captions: { cues: structuredClone(cues) } } : {}),
  })
  timeline.length = 10_000
  timeline.playhead = 0
  const view = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [10_000] })
  flushSync()
  return view
}

/** the Captions menu's item `label` (the menu the editor's overlay host draws) */
async function itemOf(view: ReturnType<typeof row>, label: string) {
  await fireEvent.click(view.container.querySelector('[data-caption-menu]')!)
  flushSync()
  const item = overlays.menu?.items.find(
    (i): i is Extract<MenuItem, { label: string }> =>
      i !== 'divider' && 'label' in i && i.label === label,
  )
  expect(item, label).toBeTruthy()
  return item!
}
/** open the Captions menu and press `label` */
async function menu(view: ReturnType<typeof row>, label: string) {
  const item = await itemOf(view, label)
  overlays.menu = null
  item.onClick()
  flushSync()
}

it('Export subtitles (.srt) saves the captions as an SRT file named after the video', async () => {
  const view = row()
  await menu(view, 'Export subtitles (.srt)')
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]!.name).toBe('Launch film.srt')
  const text = (await saved[0]!.blob.text()).replace(/\r\n/g, '\n')
  expect(text.trim()).toBe(
    [
      '1',
      '00:00:01,000 --> 00:00:02,500',
      'Hello there',
      '',
      '2',
      '00:00:03,000 --> 00:00:04,200',
      'Second line',
    ].join('\n'),
  )
  view.unmount()
})

it('Export subtitles (.vtt) saves a WebVTT file with the same cues', async () => {
  const view = row()
  await menu(view, 'Export subtitles (.vtt)')
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]!.name).toBe('Launch film.vtt')
  const text = (await saved[0]!.blob.text()).replace(/\r\n/g, '\n')
  expect(text.startsWith('WEBVTT')).toBe(true)
  expect(text).toContain('00:00:01.000 --> 00:00:02.500\nHello there')
  expect(text).toContain('00:00:03.000 --> 00:00:04.200\nSecond line')
  view.unmount()
})

it('the export items are off without captions', async () => {
  const view = row([])
  expect((await itemOf(view, 'Export subtitles (.srt)')).disabled).toBe(true)
  expect((await itemOf(view, 'Export subtitles (.vtt)')).disabled).toBe(true)
  view.unmount()
})

it('Remove all captions empties the row as one undo step', async () => {
  const view = row()
  await menu(view, 'Remove all captions')
  expect(editor.doc.captions?.cues ?? []).toHaveLength(0)
  expect(view.container.querySelectorAll('[data-cue]')).toHaveLength(0)
  editor.undo()
  expect(editor.doc.captions!.cues.map((c) => c.id)).toEqual(['a', 'b'])
  view.unmount()
})

it('Caption style… opens the style popover and shows a caption on the preview stage', async () => {
  const view = row()
  timeline.stopPreview()
  await menu(view, 'Caption style…')
  await tick()
  expect(document.querySelector('[role="dialog"][aria-label="Caption style"]')).toBeTruthy()
  expect(document.querySelector('[data-caption-style]')).toBeTruthy()
  // the playhead shows no caption: the stage moves to the first one
  expect(timeline.playhead).toBe(1000)
  expect(timeline.previewing).toBe(true)
  view.unmount()
})

it('each style control changes the style, one undo step each, and the caption drawn with it', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const frame = { width: 1920, height: 1080 }
  const drawn = () => captionLayout(editor.doc, 1500, frame)!.element
  const before = drawn()
  const steps = editor.past.length

  // Size: a share of the frame's short side
  const size = pop.querySelector<HTMLInputElement>('[data-caption-size]')!
  size.value = '8'
  await fireEvent.change(size)
  expect(captionStyle(editor.doc).size).toBeCloseTo(0.08)
  expect(drawn().fontSize).toBe(Math.round(0.08 * 1080))
  expect(drawn().fontSize).not.toBe(before.fontSize)

  // Text color
  const color = pop.querySelector<HTMLInputElement>('[data-caption-color]')!
  color.value = '#ffcc00'
  await fireEvent.change(color)
  expect(captionStyle(editor.doc).color).toBe('#FFCC00')
  expect(drawn().color).toBe('#FFCC00')

  // Behind the text: a plate is a box colour, an outline a stroke, None neither
  const pick = async (label: string) => {
    const button = [...pop.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
      (b) => b.textContent?.trim() === label,
    )!
    await fireEvent.click(button)
  }
  await pick('Outline')
  expect(captionStyle(editor.doc).background).toBe('outline')
  expect(drawn().strokeWidth).toBeGreaterThan(0)
  expect(drawn().backgroundColor).toBeUndefined()
  await pick('None')
  expect(drawn().strokeWidth ?? 0).toBe(0)
  expect(drawn().backgroundColor).toBeUndefined()
  await pick('Plate')
  expect(drawn().backgroundColor).toBeTruthy()

  // Position: top or bottom of the frame
  await pick('Top')
  expect(captionStyle(editor.doc).position).toBe('top')
  expect(drawn().verticalAlign).toBe('top')
  await pick('Bottom')
  expect(drawn().verticalAlign).toBe('bottom')

  expect(editor.past.length - steps).toBe(7)
  view.unmount()
})

it('the Font control sets the captions font, which the caption is drawn in', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const was = captionStyle(editor.doc).font
  await fireEvent.click(pop.querySelector<HTMLButtonElement>('button[title="Font family"]')!)
  flushSync()
  const option = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[data-font-family]')].find(
      (el) => el.getAttribute('data-font-family') !== was,
    )
    if (!found) throw new Error('no font list yet')
    return found
  })
  const family = option.getAttribute('data-font-family')!
  await fireEvent.click(option)
  expect(captionStyle(editor.doc).font).toBe(family)
  expect(captionLayout(editor.doc, 1500, { width: 1920, height: 1080 })!.element.fontFamily).toBe(
    family,
  )
  view.unmount()
})

it('Spoken words and Words to come set readColor and unreadColor', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const read = pop.querySelector<HTMLInputElement>('[data-caption-read-color]')!
  const unread = pop.querySelector<HTMLInputElement>('[data-caption-unread-color]')!
  // absent: both show the text colour, and the style has neither
  expect([read.value, unread.value]).toEqual(['#ffffff', '#ffffff'])
  expect(captionStyle(editor.doc).readColor).toBeUndefined()
  const steps = editor.past.length
  read.value = '#ffcc00'
  await fireEvent.change(read)
  unread.value = '#808080'
  await fireEvent.change(unread)
  expect(captionStyle(editor.doc)).toMatchObject({ readColor: '#FFCC00', unreadColor: '#808080' })
  expect(editor.past.length - steps).toBe(2)
  editor.undo()
  expect(captionStyle(editor.doc).unreadColor).toBeUndefined()
  view.unmount()
})
