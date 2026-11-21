// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Export dialog's video and GIF options (docs/spec/video.md, 4): the frame rate and the
// Sound choice reach the export, and the summary counts the frames at that rate.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { frameCount, planVideo } from '../../export/video/plan'
import { ui } from '../uiState.svelte'
import { waitForTemplateMusic } from '../template-music-wait.svelte'
import ExportDialog from './ExportDialog.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn(async () => true) }) }))
const calls = vi.hoisted(
  () => [] as { fps: number; sound?: boolean; container?: string; audio?: string[] }[],
)
vi.mock('../../export/video', () => ({
  exportVideo: async (
    doc: { audio?: { id: string }[] },
    opts: { fps: number; sound?: boolean },
  ) => {
    calls.push({ ...opts, audio: (doc.audio ?? []).map((c) => c.id) })
    return { blob: new Blob(), ext: 'mp4', notes: [], simplified: [], skipped: [] }
  },
}))

afterEach(() => {
  calls.length = 0
  ui.dialog = null
  document.body.replaceChildren()
})

/** a 4 s video of two scenes whose music is a built-in sound on the Music lane */
async function openVideo() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages = [createPage('#ffffff'), createPage('#10b040')]
  for (const p of doc.pages) p.advanceAfter = 2000
  doc.audio = [{ id: 'm', track: 'music', src: 'chime', name: 'Chime', start: 0, duration: 4000 }]
  editor.loadDoc(doc)
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await tick()
}
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(
    (b) => b.textContent?.trim() === label,
  )!
const exportNow = async () => {
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(calls).toHaveLength(1))
  return calls[0]!
}

it('60 fps exports the video at 60 frames a second and counts its frames so', async () => {
  await openVideo()
  await fireEvent.click(button('60 fps'))
  await tick()
  const frames = frameCount(planVideo(editor.doc, { pages: [0, 1], perPage: 3000 }), 60)
  expect(frames).toBe(240)
  expect(document.querySelector('[data-video-summary]')?.textContent).toContain(`${frames} frames`)
  expect((await exportNow()).fps).toBe(60)
})

it('30 fps is the default frame rate of a video', async () => {
  await openVideo()
  expect((await exportNow()).fps).toBe(30)
})

it('a video with sound exports it by default, and Sound off exports none', async () => {
  await openVideo()
  const sound = document.querySelector<HTMLInputElement>('[data-testid="export-sound"]')!
  // the sound planner loads with the Video format, then the default follows the document
  await vi.waitFor(() => expect(sound.checked).toBe(true))
  sound.checked = false
  await fireEvent.change(sound)
  await tick()
  expect((await exportNow()).sound).toBe(false)
})

it('an animated GIF exports at 15 fps when chosen, and never with sound', async () => {
  await openVideo()
  await fireEvent.click(document.querySelector('[title="Export as Animated GIF"]')!)
  await tick()
  await fireEvent.click(button('15 fps'))
  await tick()
  const got = await exportNow()
  expect(got.fps).toBe(15)
  expect(got.sound).toBe(false)
})

it('an export waits for the template music and exports it', async () => {
  await openVideo()
  // a template's music clip on its way (docs/spec/video.md, 1, Templates with sound and captions)
  const base = editor.doc
  const tune = {
    id: 'tune',
    track: 'music' as const,
    src: '',
    piece: 'p',
    name: 'Tune',
    start: 0,
    duration: 4000,
  }
  let arrive!: () => void
  const job = new Promise<void>((resolve) => (arrive = resolve)).then(() => {
    editor.amendFrom(base, (d) => {
      d.audio = [...(d.audio ?? []), { ...tune, src: 'data:audio/mpeg;base64,AA==' }]
    })
  })
  waitForTemplateMusic([tune], base, editor.past, job)
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await new Promise((r) => setTimeout(r, 20))
  // nothing is exported while the music renders
  expect(calls).toHaveLength(0)
  arrive()
  await vi.waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]!.audio).toEqual(['m', 'tune'])
})
