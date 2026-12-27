// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Captions row of the timeline (docs/spec/video.md, 10).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { encodeText } from '@gladoffice/platform/text-legacy'
import type { CaptionCue } from '../../types'
import { createDocument } from '../../utils/factory'
import CaptionRow from './CaptionRow.svelte'
import { importSubtitles } from './captions-io'
import { timeline } from './state.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
// error toasts offer "Copy error details" here, as in a browser with a clipboard
vi.mock('@gladoffice/platform/error-report', () => ({
  canCopyEditorError: () => true,
  copyEditorError: vi.fn(),
}))

const loadVideo = (cues: CaptionCue[] = []) =>
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    ...(cues.length ? { captions: { cues } } : {}),
  })

afterEach(() => document.body.replaceChildren())

it('the Captions row adds, edits, moves and removes cues', async () => {
  loadVideo([{ id: 'a', start: 3000, end: 4000, text: 'Later' }])
  timeline.length = 10_000
  timeline.playhead = 2000
  const row = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [10_000] })
  flushSync()
  // + adds a cue at the playhead, cut at the next one, and opens its text
  await fireEvent.click(row.container.querySelector('[data-add-caption]')!)
  await tick()
  const added = editor.doc.captions!.cues[0]!
  expect([added.start, added.end]).toEqual([2000, 3000])
  const box = row.container.querySelector<HTMLTextAreaElement>(`[data-cue-editor="${added.id}"]`)!
  await fireEvent.input(box, { target: { value: 'Hello' } })
  await fireEvent.keyDown(box, { key: 'Enter' })
  await tick()
  expect(editor.doc.captions!.cues[0]!.text).toBe('Hello')
  // the keyboard: Shift+Left moves it a second, Alt+Right trims its end, Delete removes it
  const block = () => row.container.querySelector<HTMLElement>(`[data-cue="${added.id}"]`)!
  await fireEvent.keyDown(block(), { key: 'ArrowLeft', shiftKey: true })
  expect(editor.doc.captions!.cues[0]).toMatchObject({ start: 1000, end: 2000 })
  await fireEvent.keyDown(block(), { key: 'ArrowRight', altKey: true })
  expect(editor.doc.captions!.cues[0]).toMatchObject({ start: 1000, end: 2100 })
  // an edit ended empty removes the cue; Escape keeps the old text
  await fireEvent.dblClick(row.container.querySelector('[data-cue="a"]')!)
  await tick()
  const other = row.container.querySelector<HTMLTextAreaElement>('[data-cue-editor="a"]')!
  await fireEvent.input(other, { target: { value: 'Changed' } })
  await fireEvent.keyDown(other, { key: 'Escape' })
  expect(editor.doc.captions!.cues[1]!.text).toBe('Later')
  await fireEvent.keyDown(block(), { key: 'Delete' })
  expect(editor.doc.captions!.cues.map((c) => c.id)).toEqual(['a'])
  editor.undo()
  expect(editor.doc.captions!.cues).toHaveLength(2)
  row.unmount()
})

it('+ at a taken playhead adds the cue in the next gap, and a kept cue is shown', async () => {
  loadVideo()
  timeline.length = 10_000
  timeline.playhead = 0
  const row = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [10_000] })
  flushSync()
  for (const text of ['One', 'Two', 'Three']) {
    timeline.playhead = 0
    await fireEvent.click(row.container.querySelector('[data-add-caption]')!)
    await tick()
    const box = row.container.querySelector<HTMLTextAreaElement>('[data-cue-editor]')!
    await fireEvent.input(box, { target: { value: text } })
    await fireEvent.keyDown(box, { key: 'Enter' })
    await tick()
    await tick()
    // the playhead goes into the kept cue's end, where the preview shows it
    const kept = editor.doc.captions!.cues.at(-1)!
    expect(timeline.playhead).toBeGreaterThanOrEqual(kept.start)
    expect(timeline.playhead).toBeLessThan(kept.end)
    expect(timeline.previewing).toBe(true)
  }
  expect(editor.doc.captions!.cues.map((c) => [c.start, c.end, c.text])).toEqual([
    [0, 2000, 'One'],
    [2000, 4000, 'Two'],
    [4000, 6000, 'Three'],
  ])
  timeline.stopPreview()
  row.unmount()
})

it('a cue starting at or after the video end is drawn muted', () => {
  loadVideo([
    { id: 'in', start: 1000, end: 2000, text: 'In' },
    { id: 'out', start: 5000, end: 6000, text: 'Out' },
  ])
  timeline.length = 5000
  const row = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [5000] })
  flushSync()
  const past = (id: string) =>
    row.container.querySelector(`[data-cue="${id}"]`)!.hasAttribute('data-cue-past')
  expect([past('in'), past('out')]).toEqual([false, true])
  row.unmount()
})

it('a refused caption and a file without captions say so in a plain toast', async () => {
  loadVideo()
  timeline.length = 1_800_000
  timeline.playhead = 1_800_000
  const row = render(CaptionRow, { px: (ms: number) => ms / 1000, label: 168, ends: [] })
  flushSync()
  clearToast()
  await fireEvent.click(row.container.querySelector('[data-add-caption]')!)
  expect(lastToast()).toMatchObject({
    text: 'A caption cannot start past the 30-minute end.',
  })
  expect(lastToast()!.action).toBeUndefined()
  clearToast()
  expect(await importSubtitles(new File(['nothing here'], 'bad.srt'))).toBe(false)
  expect(lastToast()).toMatchObject({ text: 'No captions found in bad.srt' })
  expect(lastToast()!.action).toBeUndefined()
  row.unmount()
})

it('subtitle import reads UTF-16 and legacy text', async () => {
  for (const encoding of ['utf-16be', 'shift_jis'] as const) {
    loadVideo()
    const text = '明日はみんなで映画を見に行きましょう。'
    const bytes = encodeText(
      '1\r\n00:00:01,000 --> 00:00:03,000\r\n' + text + '\r\n',
      encoding,
      encoding === 'utf-16be',
    )!
    await importSubtitles(new File([bytes.slice().buffer], 'movie.srt'))
    expect(editor.doc.captions?.cues.map((c) => c.text)).toEqual([text])
  }
})
