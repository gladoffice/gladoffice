// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Zoom in where things happen, from a clip's menu (docs/spec/video.md, 15, A clip recorded
// elsewhere). The watching itself is made up; its worker is measured in a browser.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { lastToast } from '../../../dev/src/toasts'
import { effectsOf } from '../../animation/effects'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import type { Watched } from '../../video/clip-zooms'
import { sceneRows } from '../../video/rows'
import { stubBrowser } from '../test-editor'
import ElementRows from './ElementRows.svelte'

vi.setConfig({ testTimeout: 60_000 })
beforeAll(stubBrowser)

type Options = { signal: AbortSignal; progress: (share: number) => void }
const watch = vi.hoisted(() => ({ clip: vi.fn() }))
vi.mock('../../video/watch-clip', () => ({ watchClip: watch.clip }))

const typing = [2000, 2500, 3000, 3500].map((at) => ({ at, box: [0.2, 0.2, 0.3, 0.3] as const }))
const clip = () => editor.page.elements[0]!
const notice = () => document.querySelector('[data-transcribe-step="watch"]')

let options: Options
let answer: (watched: Watched) => void
beforeEach(() => {
  document.body.innerHTML = '<div data-canvas-area></div>'
  watch.clip.mockReset().mockImplementation(
    (_file: Blob, given: Options) =>
      new Promise((resolve, reject) => {
        options = given
        answer = resolve
        given.signal.addEventListener('abort', () => reject(given.signal.reason))
      }),
  )
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  const made = (kind: 'video' | 'audio', id: string) => ({
    ...createMedia({ kind, src: `data:${kind}/mp4;base64,AAAA`, mimeType: `${kind}/mp4` }),
    id,
    width: 1920,
    height: 1080,
  })
  doc.pages[0]!.elements = [made('video', 'film'), made('audio', 'sound')]
  editor.loadDoc(doc)
})
afterEach(() => document.body.replaceChildren())

/** chooses the command in the clip's menu; false: the menu does not have it */
async function choose(id = 'film') {
  const view = render(ElementRows, {
    rows: sceneRows(editor.page, 10_000),
    offset: 0,
    scene: 10_000,
    px: (ms: number) => ms / 10,
    label: 168,
  })
  await fireEvent.contextMenu(view.container.querySelector(`[data-time-bar="${id}"]`)!)
  const command = document.querySelector('[data-clip-zoom]')
  if (command) await fireEvent.click(command)
  view.unmount()
  return command !== null
}

it('the zooms of a clip land as one undo step, and a sound has no such command', async () => {
  expect(await choose('sound')).toBe(false)
  expect(await choose()).toBe(true)
  await vi.waitFor(() => expect(notice()).not.toBeNull())
  options.progress(0.421)
  flushSync()
  expect(notice()!.textContent).toContain('42%')
  // what was done meanwhile stays, and the zooms follow the clip as it is now
  editor.mapDocument((doc) => void (doc.pages[0]!.elements[0]!.time = { start: 1000, end: 9000 }))
  answer({ marks: typing, aspect: 16 / 9 })
  await vi.waitFor(() => expect(notice()).toBeNull())
  expect(effectsOf(clip()).map(({ at }) => at)).toEqual([2200])
  expect(lastToast()?.text).toContain('Zooms were added')
  editor.undo()
  expect(effectsOf(clip())).toEqual([])
  expect(clip().time).toEqual({ start: 1000, end: 9000 })
})

it('a film gets no zooms and the person is told', async () => {
  await choose()
  await vi.waitFor(() => expect(notice()).not.toBeNull())
  await vi.waitFor(() => expect(watch.clip).toHaveBeenCalled())
  answer({ marks: [], aspect: 16 / 9 })
  await vi.waitFor(() => expect(lastToast()?.text).toContain('Nothing to zoom in on'))
  expect(effectsOf(clip())).toEqual([])
  expect(editor.past).toEqual([])
})

it('Cancel stops the watching, and a second time joins the first', async () => {
  await choose()
  await vi.waitFor(() => expect(watch.clip).toHaveBeenCalled())
  await choose()
  await vi.waitFor(() =>
    expect(document.activeElement?.hasAttribute('data-transcribe-cancel')).toBe(true),
  )
  expect(watch.clip).toHaveBeenCalledTimes(1)
  await fireEvent.click(notice()!.querySelector('[data-transcribe-cancel]')!)
  await vi.waitFor(() => expect(notice()).toBeNull())
  expect(options.signal.aborted).toBe(true)
  expect(effectsOf(clip())).toEqual([])
})
