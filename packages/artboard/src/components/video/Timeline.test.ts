// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The timeline panel (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import { createMedia } from '../../media/media'
import { removeAudioClips } from '../../video/ops'
import Timeline from './Timeline.svelte'
import { timeline } from './state.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
// the music library's catalogue: a library piece made before clips kept their tempo
vi.mock('../../video/piece-tempo', async (load) => ({
  ...(await load<typeof import('../../video/piece-tempo')>()),
  loadPieceTempos: vi.fn(
    async (ids: readonly string[]) =>
      new Map(ids.map((id) => [id, { bpm: 120, beatsPerBar: 4 }] as const)),
  ),
}))
// bind:clientHeight measures with it
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
// a video clip's thumbnails wait for their bar to show
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(() => {
  timeline.stopPreview()
  document.body.replaceChildren()
})

const loadVideo = () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  editor.loadDoc(doc)
  timeline.collapsed = false
}

it('the ruler takes the focus on a press and moves the playhead with arrows, Home and End', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  const ruler = view.container.querySelector<HTMLElement>('[data-ruler]')!
  expect(ruler.tabIndex).toBe(0)
  await fireEvent.pointerDown(ruler, { button: 0, pointerId: 1, clientX: 0 })
  await fireEvent.pointerUp(ruler, { pointerId: 1, clientX: 0 })
  expect(document.activeElement).toBe(ruler)
  timeline.seek(2000)
  await fireEvent.keyDown(ruler, { key: 'ArrowRight' })
  expect(timeline.playhead).toBe(2100)
  await fireEvent.keyDown(ruler, { key: 'ArrowLeft', shiftKey: true })
  expect(timeline.playhead).toBe(1100)
  await fireEvent.keyDown(ruler, { key: 'End' })
  expect(timeline.playhead).toBe(10_000)
  await fireEvent.keyDown(ruler, { key: 'Home' })
  expect(timeline.playhead).toBe(0)
  view.unmount()
})

it('Enter in the Scene length field leaves it, so Ctrl+Z undoes the edit', async () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  const field = view.getByRole('textbox', { name: 'Scene length' }) as HTMLInputElement
  // the unit is inside the field (docs/spec/shell.md, Units inside number fields)
  expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('s')
  field.focus()
  await fireEvent.input(field, { target: { value: '4' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(editor.doc.pages[0]!.advanceAfter).toBe(4000)
  expect(document.activeElement).not.toBe(field)
  view.unmount()
})

it('the timeline zoom buttons are named apart from the canvas zoom', () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  expect(view.getByRole('button', { name: 'Zoom timeline in' })).toBeTruthy()
  expect(view.getByRole('button', { name: 'Zoom timeline out' })).toBeTruthy()
  expect(view.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  view.unmount()
})

it("a selected clip's ⋯ opens its menu, and the transport's Split splits it at the playhead", async () => {
  loadVideo()
  const clip = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
    id: 'clip',
    time: { start: 0, end: 6000 },
  }
  editor.mapDocument((d) => void (d.pages[0]!.elements = [clip]))
  const view = render(Timeline)
  flushSync()
  // nothing selected: neither shows
  expect(view.queryByRole('button', { name: 'Clip menu' })).toBeNull()
  expect(view.queryByRole('button', { name: 'Split at the playhead' })).toBeNull()
  editor.select(['clip'])
  flushSync()
  await fireEvent.click(view.getByRole('button', { name: 'Clip menu' }))
  expect(document.querySelector('[data-clip-menu]')).toBeTruthy()
  // Split: disabled at the clip's very start, splits once the playhead is inside it
  // the transport's (the menu has one too)
  const split = view.container.querySelector<HTMLButtonElement>('[data-transport] [data-split]')!
  expect(split.getAttribute('aria-label')).toBe('Split at the playhead')
  timeline.seek(0)
  flushSync()
  expect(split.disabled).toBe(true)
  timeline.seek(3000)
  flushSync()
  expect(split.disabled).toBe(false)
  await fireEvent.click(split)
  expect(editor.doc.pages[0]!.elements.map((e) => e.time)).toEqual([
    { end: 3000 },
    { start: 3000, end: 6000 },
  ])
  view.unmount()
})

it("the clip menu's Split at the playhead splits the clip there and closes, one undo step", async () => {
  loadVideo()
  const clip = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
    id: 'clip',
    time: { start: 0, end: 6000 },
  }
  editor.mapDocument((d) => void (d.pages[0]!.elements = [clip]))
  const view = render(Timeline)
  flushSync()
  editor.select(['clip'])
  timeline.seek(2500)
  flushSync()
  await fireEvent.click(view.getByRole('button', { name: 'Clip menu' }))
  const item = document.querySelector<HTMLButtonElement>('[data-clip-menu] [data-clip-split]')!
  expect(item.disabled).toBe(false)
  await fireEvent.click(item)
  flushSync()
  expect(document.querySelector('[data-clip-menu]')).toBeNull()
  expect(editor.doc.pages[0]!.elements.map((e) => e.time)).toEqual([
    { end: 2500 },
    { start: 2500, end: 6000 },
  ])
  // the timeline shows two bars
  expect(view.container.querySelectorAll('[data-time-bar]')).toHaveLength(2)
  editor.undo()
  flushSync()
  expect(editor.doc.pages[0]!.elements.map((e) => e.time)).toEqual([{ start: 0, end: 6000 }])
  expect(view.container.querySelectorAll('[data-time-bar]')).toHaveLength(1)
  view.unmount()
})

it('Fit timeline shows the whole video, and a scene added past the window fits it once', async () => {
  loadVideo()
  // the tracks are 1000 px wide here
  const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 1000 })
  try {
    const view = render(Timeline)
    flushSync()
    /** px the video's end and the Add scene button after it reach, with the name column */
    const reach = (seconds: number) => 168 + timeline.zoom * seconds + 48
    timeline.setZoom(400)
    await fireEvent.click(view.getByRole('button', { name: 'Fit timeline' }))
    expect(reach(10)).toBeLessThanOrEqual(1000)
    expect(reach(10)).toBeGreaterThan(950)
    // a scene that still fits leaves the zoom alone
    timeline.setZoom(20)
    editor.addPage(0)
    flushSync()
    expect(timeline.zoom).toBe(20)
    // one past the window fits the timeline once
    timeline.setZoom(60)
    editor.addPage(1)
    flushSync()
    await tick()
    expect(reach(20)).toBeLessThanOrEqual(1000)
    expect(reach(20)).toBeGreaterThan(950)
    view.unmount()
  } finally {
    Object.defineProperty(Element.prototype, 'clientWidth', width)
  }
})

it('the panel draws the drag time beside the pointer', () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  expect(view.container.querySelector('[data-drag-time]')).toBeNull()
  timeline.dragTime = { ms: 3200, x: 300, y: 120 }
  flushSync()
  const label = view.container.querySelector<HTMLElement>('[data-drag-time]')!
  expect(label.textContent?.trim()).toBe('0:03.2')
  expect(label.style.left).toBe('312px')
  timeline.dragTime = null
  flushSync()
  expect(view.container.querySelector('[data-drag-time]')).toBeNull()
  view.unmount()
})

it('an audio file added in a video becomes a Music clip at the playhead', () => {
  loadVideo()
  const view = render(Timeline)
  flushSync()
  timeline.seek(2000)
  const song = {
    ...createMedia({ kind: 'audio', src: 'data:audio/mpeg;base64,AAAA', mimeType: 'audio/mpeg' }),
    name: 'Song',
    duration: 3000,
  }
  expect(editor.soundToLane?.(song)).toBe(true)
  expect(editor.doc.audio).toEqual([
    expect.objectContaining({ track: 'music', name: 'Song', start: 2000, duration: 3000 }),
  ])
  expect(editor.doc.pages[0]!.elements).toEqual([])
  // a video file stays an element
  const clip = createMedia({
    kind: 'video',
    src: 'data:video/mp4;base64,AA==',
    mimeType: 'video/mp4',
  })
  expect(editor.soundToLane?.(clip)).toBe(false)
  view.unmount()
  expect(editor.soundToLane).toBeNull()
})

it('the tracks after the last scene are dimmed', () => {
  loadVideo()
  timeline.setZoom(80)
  const view = render(Timeline)
  flushSync()
  const dim = view.container.querySelector<HTMLElement>('[data-past-end]')!
  // the 168 px name column and 10 s at 80 px a second
  expect(dim.style.left).toBe(`${168 + 800}px`)
  expect(dim.getAttribute('aria-hidden')).toBe('true')
  view.unmount()
})

it('on a phone the timeline starts folded and opens as a sheet over the canvas', async () => {
  loadVideo()
  // unfolded on a wider window: a phone still starts with the sheet closed
  timeline.collapsed = false
  const view = render(Timeline, { phone: true })
  flushSync()
  expect(view.queryByRole('group', { name: 'Tracks' })).toBeNull()
  expect(view.container.querySelector('[data-timeline-resize]')).toBeNull()
  const section = view.container.querySelector<HTMLElement>('[data-video-timeline]')!
  expect(section.style.height).toBe('')
  await fireEvent.click(view.getByRole('button', { name: 'Show timeline' }))
  const sheet = view.container.querySelector<HTMLElement>('[data-timeline-sheet]')!
  expect(sheet.getAttribute('aria-label')).toBe('Tracks')
  // over the canvas: the panel itself stays the transport bar's height
  expect(section.style.height).toBe('')
  expect(view.container.querySelector('[data-timeline-resize]')).toBeNull()
  await fireEvent.click(view.getByRole('button', { name: 'Hide timeline' }))
  expect(view.container.querySelector('[data-timeline-sheet]')).toBeNull()
  // the wider window's fold is untouched
  expect(timeline.collapsed).toBe(false)
  view.unmount()
})

// ── the beat grid (docs/spec/video.md, 3, Beat grid)

/** a Music clip from the start of the video: `tempo` its own, `piece` a library piece */
const addMusic = (clip: { bpm?: number; beatsPerBar?: number; piece?: string } = {}) =>
  editor.mapDocument(
    (d) =>
      void (d.audio = [
        {
          id: 'song',
          track: 'music',
          src: 'data:audio/mpeg;base64,AA==',
          name: 'Song',
          start: 0,
          duration: 10_000,
          ...clip,
        },
      ]),
  )

it('the Beat grid toggle shows only when the video has a tempo', async () => {
  localStorage.removeItem('gladoffice.video.timelineBeats')
  timeline.beats = true
  loadVideo()
  const view = render(Timeline)
  flushSync()
  const toggle = () => view.queryByRole('button', { name: 'Beat grid' })
  // no music, then an uploaded clip: no tempo, no toggle, no marks
  expect(toggle()).toBeNull()
  addMusic()
  flushSync()
  expect(toggle()).toBeNull()
  expect(view.container.querySelector('[data-beat-mark]')).toBeNull()
  // a library piece with its tempo: on by default, next to snapping
  addMusic({ bpm: 120, beatsPerBar: 4 })
  flushSync()
  const button = toggle()!
  expect(button.getAttribute('aria-pressed')).toBe('true')
  expect(button.previousElementSibling?.hasAttribute('data-snap')).toBe(true)
  expect(view.container.querySelector('[data-beat-mark]')).toBeTruthy()
  // off: no marks, and the choice is kept
  await fireEvent.click(button)
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(view.container.querySelector('[data-beat-mark]')).toBeNull()
  expect(localStorage.getItem('gladoffice.video.timelineBeats')).toBe('0')
  await fireEvent.click(button)
  expect(localStorage.getItem('gladoffice.video.timelineBeats')).toBe('1')
  // a piece made before clips kept their tempo: looked up in the catalogue
  addMusic({ piece: 'some-piece' })
  flushSync()
  await vi.waitFor(() => expect(toggle()).toBeTruthy())
  // the tempo stays in memory: the document is not changed
  expect(editor.doc.audio![0]!.bpm).toBeUndefined()
  view.unmount()
})

it('marks closer than 6 px are left out', () => {
  timeline.beats = true
  loadVideo()
  // 120 bpm: a beat every 500 ms, a bar every 2 s
  addMusic({ bpm: 120, beatsPerBar: 4 })
  const count = (zoom: number) => {
    timeline.setZoom(zoom)
    const view = render(Timeline)
    flushSync()
    const marks = [...view.container.querySelectorAll<HTMLElement>('[data-beat-mark]')]
    const bars = marks.filter((m) => m.hasAttribute('data-bar-mark')).length
    const lines = view.container.querySelectorAll('[data-bar-line]').length
    view.unmount()
    return { beats: marks.length - bars, bars, lines }
  }
  // 10 px a beat: beats and bars, a faint line behind the rows for each bar
  const near = count(20)
  expect(near.beats).toBeGreaterThan(0)
  expect(near.bars).toBeGreaterThan(0)
  expect(near.lines).toBe(near.bars)
  // 4 px a beat, 16 px a bar: the bars only
  const far = count(8)
  expect(far).toMatchObject({ beats: 0 })
  expect(far.bars).toBeGreaterThan(0)
  // 4 px a bar: nothing
  expect(count(2)).toEqual({ beats: 0, bars: 0, lines: 0 })
})

it('a bar snaps to the nearest beat when the grid and snapping are on', async () => {
  loadVideo()
  // 130 bpm: beats at 0, 462, 923, 1385, 1846 … ms, off the 100 ms grid
  addMusic({ bpm: 130 })
  editor.mapDocument(
    (d) =>
      void (d.pages[0]!.elements = [createShape({ id: 'box', time: { start: 1000, end: 3000 } })]),
  )
  timeline.snap = true
  timeline.setZoom(100)
  const view = render(Timeline)
  flushSync()
  const drag = async (beats: boolean) => {
    timeline.beats = beats
    editor.mapDocument((d) => void (d.pages[0]!.elements[0]!.time = { start: 1000, end: 3000 }))
    flushSync()
    const bar = view.container.querySelector<HTMLElement>('[data-time-bar="box"]')!
    // 35 px: 350 ms, to 1350 ms
    await fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 300 })
    await fireEvent.pointerMove(bar, { pointerId: 1, clientX: 335 })
    await fireEvent.pointerUp(bar, { pointerId: 1, clientX: 335 })
    return editor.page.elements[0]!.time
  }
  expect(await drag(true)).toEqual({ start: 1385, end: 3385 })
  // the grid off: the 100 ms grid as before
  expect(await drag(false)).toEqual({ start: 1400, end: 3400 })
  // snapping off: no beat either
  timeline.snap = false
  expect(await drag(true)).toEqual({ start: 1350, end: 3350 })
  timeline.snap = true
  timeline.beats = true
  view.unmount()
})

it('a clip deleted or undone away leaves the selection', async () => {
  loadVideo()
  const clip = (id: string, start: number) => ({
    id,
    track: 'sfx' as const,
    name: id,
    src: '',
    start,
    duration: 200,
  })
  editor.mapDocument((d) => void (d.audio = [clip('a', 0), clip('b', 1000), clip('c', 2000)]))
  const view = render(Timeline)
  flushSync()
  timeline.pick(['a', 'b', 'c'], 'c')
  flushSync()
  removeAudioClips(['c'])
  flushSync()
  expect([...timeline.picked].sort()).toEqual(['a', 'b'])
  expect(timeline.clip).toBeNull()
  editor.undo()
  editor.undo()
  flushSync()
  expect([...timeline.picked]).toEqual([])
  view.unmount()
})

it('S in a modal dialog over the video (the template library) never splits the clip behind it', async () => {
  loadVideo()
  const clip = {
    ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA==', mimeType: 'video/mp4' }),
    id: 'clip',
    time: { start: 0, end: 6000 },
  }
  editor.mapDocument((d) => void (d.pages[0]!.elements = [clip]))
  const view = render(Timeline)
  flushSync()
  editor.select(['clip'])
  timeline.seek(3000)
  flushSync()
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-modal', 'true')
  const category = document.createElement('button')
  dialog.append(category)
  document.body.append(dialog)
  await fireEvent.keyDown(category, { key: 's' })
  expect(editor.doc.pages[0]!.elements).toHaveLength(1)
  // outside it, S still splits
  await fireEvent.keyDown(document.body, { key: 's' })
  expect(editor.doc.pages[0]!.elements).toHaveLength(2)
  // a Russian S, by its place
  timeline.seek(4500)
  flushSync()
  await fireEvent.keyDown(document.body, { key: 'ы', code: 'KeyS' })
  expect(editor.doc.pages[0]!.elements).toHaveLength(3)
  view.unmount()
})
