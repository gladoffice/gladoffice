// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Record the screen in a video (docs/spec/video.md, 15): the dialog, what it asks for and what
// lands. No device is opened: the streams and the recorder are made up.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { lastToast } from '../../../dev/src/toasts'
import { effectsOf } from '../../animation/effects'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import { FakeRecorder, fakeRecorder, fakeStream } from '../../talk/fake-recorder'
import { Takes } from '../../talk/takes'
import { createPage, createShape } from '../../utils/factory'
import type { TalkClip } from '../../types-show'
import type { ActionMark } from '../../video/action-zooms'
import { closeEditor, openEditor, stubBrowser } from '../test-editor'
import { ui } from '../uiState.svelte'

vi.setConfig({ testTimeout: 60_000 })

const clip = vi.hoisted(() => ({
  marks: [] as ActionMark[],
  unreadable: false,
  /** what happens in the editor meanwhile */
  reading: () => {},
}))
vi.mock('../../media/import', async (original) => ({
  ...(await original<object>()),
  mediaFromFile: async (file: File) => {
    clip.reading()
    return clip.unreadable
      ? null
      : createMedia({
          kind: 'video',
          src: 'data:video/webm;base64,AAAA',
          mimeType: file.type,
          width: 960,
          height: 540,
        })
  },
}))
vi.mock('../../video/watch-clip', () => ({ watchClip: async () => ({ marks: clip.marks }) }))
// the recorder's file is no video: cut at every tenth minute (video/split-recording.test.ts)
vi.mock('../../video/split-recording', () => ({
  splitRecording: async (file: Blob, length: number, camera: TalkClip[], voice: TalkClip[]) =>
    Array.from({ length: Math.ceil(length / 600_000) }, (_, k) => {
      const [from, to] = [k * 600_000, Math.min(length, (k + 1) * 600_000)]
      const cut = (clips: TalkClip[]) =>
        clips.map((clip) => ({ ...clip, at: from, duration: to - from, offset: 200 }))
      return { from, to, offset: 200, file, camera: cut(camera), voice: cut(voice) }
    }),
}))

let asked: string[] = []
let opened: ReturnType<typeof fakeStream>[] = []
let refused = false
let now = 0
const give = (what: string, kind: 'audio' | 'video') => {
  asked.push(what)
  const device = fakeStream(kind)
  opened.push(device)
  return device.stream
}

beforeAll(stubBrowser)
beforeEach(() => {
  asked = []
  opened = []
  refused = false
  now = 1000
  Object.assign(clip, { marks: [], unreadable: false, reading: () => {} })
  fakeRecorder()
  vi.stubGlobal('navigator', {
    ...navigator,
    language: 'en',
    mediaDevices: {
      getDisplayMedia: async () => give('screen', 'video'),
      getUserMedia: async ({ audio }: MediaStreamConstraints) => {
        if (audio && refused) throw new DOMException('no', 'NotAllowedError')
        return audio ? give('voice', 'audio') : give('camera', 'video')
      },
      enumerateDevices: async () => [],
    },
  })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => {
  closeEditor()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const find = <T extends HTMLElement>(selector: string) =>
  vi.waitFor(
    () => {
      flushSync()
      const node = document.querySelector<T>(selector)
      if (!node) throw new Error(`no ${selector}`)
      return node
    },
    { timeout: 20_000 },
  )

async function record({ voice = false, camera = false } = {}) {
  ui.dialog = 'record-screen'
  if (voice) (await find('[data-screen-voice]')).click()
  if (camera) {
    ;(await find('[data-talk-camera]')).click()
    await find('[data-talk-preview]')
  }
  ;(await find('[data-screen-record]')).click()
}
async function stopAt(ms: number) {
  const stop = await find('[data-recording-stop]')
  now = 1000 + ms
  stop.click()
}
const released = () => opened.map((device) => device.released.mock.calls.length > 0)
const elements = () => editor.doc.pages.flatMap((page) => page.elements)

it('Record asks for the screen first, then the microphone, and only for what was chosen', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  await record()
  await stopAt(4000)
  await vi.waitFor(() => expect(elements()).toHaveLength(1))
  expect(asked).toEqual(['screen'])

  asked = []
  await record({ voice: true, camera: true })
  await stopAt(6000)
  await vi.waitFor(() => expect(elements()).toHaveLength(4))
  expect(asked).toEqual(['camera', 'screen', 'voice'])
  await vi.waitFor(() => expect(released()).toEqual([true, true, true, true]))
})

it('a microphone refused ends the sharing and says so', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  refused = true
  await record({ voice: true })
  expect((await find('[data-record-screen] [role="alert"]')).textContent).toContain(
    'Microphone access was denied',
  )
  expect(released()).toEqual([true])
  expect(ui.recording).toBeNull()
  expect(FakeRecorder.made).toHaveLength(0)
})

it('the recording lands in one undo step and its zooms in another', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  clip.marks = Array.from({ length: 8 }, (_, i) => ({
    at: 2000 + i * 500,
    box: [0.2, 0.2, 0.25, 0.22],
  }))
  await record({ voice: true })
  await stopAt(9000)
  const zoomed = () => effectsOf(elements()[0]!).filter((step) => step.params?.zoomPath)
  await vi.waitFor(() => expect(zoomed()).toHaveLength(1))
  expect(editor.page.advanceAfter).toBe(9000)
  expect(elements()[0]).toMatchObject({ width: 1920, height: 1080 })
  expect(editor.selection).toEqual([elements()[0]!.id])
  editor.undo()
  expect(elements()).toHaveLength(2)
  expect(effectsOf(elements()[0]!)).toHaveLength(0)
  editor.undo()
  expect(elements()).toHaveLength(0)
})

it('a recording of 25 minutes is three scenes, taken back by one undo after its zooms', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  // typing over the first cut
  clip.marks = Array.from({ length: 20 }, (_, i) => ({
    at: 595_000 + i * 500,
    box: [0.2, 0.2, 0.25, 0.22],
  }))
  await record({ voice: true, camera: true })
  await stopAt(25 * 60_000)
  const zooms = () => editor.doc.pages.map(({ elements }) => effectsOf(elements[0]!).length)
  await vi.waitFor(() => expect(zooms()).toEqual([1, 1, 0]))
  expect(editor.doc.pages.map((page) => page.advanceAfter)).toEqual([600_000, 600_000, 300_000])
  expect(editor.pageIndex).toBe(0)
  expect(elements()).toHaveLength(9)
  // a scene deleted takes its voice along, and undo brings it back
  const voices = () => elements().filter((el) => el.type === 'media' && el.clip?.voice)
  editor.deletePages([1])
  expect(voices()).toHaveLength(2)
  editor.undo()
  expect(voices()).toHaveLength(3)
  editor.undo()
  expect(zooms()).toEqual([0, 0, 0])
  editor.undo()
  expect(editor.doc.pages).toHaveLength(1)
  expect(elements()).toHaveLength(0)
})

it('screen, voice and camera together stop at 380 MB, with a message, and land', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  await record({ voice: true })
  await find('[data-recording-stop]')
  const [screen, voice] = FakeRecorder.made
  now = 5000
  const piece = (megabytes: number) => ({
    data: Object.defineProperty(new Blob(['x']), 'size', { value: megabytes * 1024 * 1024 }),
  })
  voice!.ondataavailable(piece(10))
  screen!.ondataavailable(piece(369))
  expect(screen!.state).toBe('recording')
  screen!.ondataavailable(piece(1))
  expect(screen!.state).toBe('inactive')
  expect(lastToast()?.text).toBe('The recording stopped because it reached 380 MB.')
  await vi.waitFor(() => expect(elements()).toHaveLength(2))
})

it('a recording past the 30 minutes of the video is offered as a file', async () => {
  const exportFile = vi.fn(async (_: OfficeFile) => true)
  await openEditor([createShape({})], {
    kind: 'video',
    width: 1920,
    height: 1080,
    context: { exportFile } as never,
  })
  clip.reading = vi.fn()
  await record()
  await stopAt(29 * 60_000 + 58_000)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
  // an imported clip stays in memory for the visit
  expect(clip.reading).not.toHaveBeenCalled()
  expect(lastToast()?.text).toBe('A video is at most 30 minutes long.')
  expect(editor.doc.pages).toHaveLength(1)
})

it('a scene filled while the recording is read leaves no room for it', async () => {
  const exportFile = vi.fn(async (_: OfficeFile) => true)
  await openEditor([createShape({})], {
    kind: 'video',
    width: 1920,
    height: 1080,
    context: { exportFile } as never,
  })
  editor.mapApart((doc) => {
    doc.pages[0]!.advanceAfter = 9 * 60_000
    doc.pages.push(
      { ...createPage(), advanceAfter: 9 * 60_000, elements: [createShape({})] },
      { ...createPage(), advanceAfter: 5000 },
    )
  })
  editor.setPageIndex(2)
  clip.reading = () => editor.mapApart((doc) => doc.pages[2]!.elements.push(createShape({})))
  await record()
  await stopAt(12 * 60_000)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
  expect(lastToast()?.text).toBe('A video is at most 30 minutes long.')
  expect(editor.doc.pages).toHaveLength(3)
})

it('on the desktop the zooms follow the pointer', async () => {
  const invoke = vi.fn(async (command: string) =>
    command === 'screen_pointer_start'
      ? true
      : command === 'screen_pointer_stop'
        ? Array.from({ length: 20 }, (_, i) => [2000 + i * 100, 0.5 + i / 1000, 0.5])
        : undefined,
  )
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  vi.stubGlobal('gladofficeDesktop', { invoke, on: () => () => {} })
  await record()
  await stopAt(9000)
  await vi.waitFor(() => expect(effectsOf(elements()[0]!)).toHaveLength(1))
  expect(invoke.mock.calls.map(([command]) => command)).toEqual([
    'screen_pointer_start',
    'screen_pointer_stop',
  ])
})

it('typing with a still pointer is found in the picture', async () => {
  clip.marks = Array.from({ length: 8 }, (_, i) => ({
    at: 2000 + i * 500,
    box: [0.2, 0.2, 0.25, 0.22],
  }))
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  vi.stubGlobal('gladofficeDesktop', {
    invoke: async (command: string) => (command === 'screen_pointer_start' ? true : []),
    on: () => () => {},
  })
  await record()
  await stopAt(9000)
  await vi.waitFor(() => expect(effectsOf(elements()[0]!)).toHaveLength(1))
})

it('a voice that cannot be read leaves the recording', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  vi.spyOn(Takes.prototype, 'clips').mockRejectedValue(new Error('unreadable'))
  await record({ voice: true })
  await stopAt(4000)
  await vi.waitFor(() => expect(elements()).toHaveLength(1))
  expect(ui.recording).toBeNull()
})

it('a recording the video cannot take is offered as files', async () => {
  const exportFile = vi.fn(async (_: OfficeFile) => true)
  await openEditor([], {
    kind: 'video',
    width: 1920,
    height: 1080,
    context: { exportFile } as never,
  })
  clip.unreadable = true
  await record({ voice: true })
  await stopAt(4000)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(2))
  vi.spyOn(FakeRecorder, 'isTypeSupported').mockImplementation(
    ((type: string) => !/^audio\/(webm|mp4)/.test(type)) as () => boolean,
  )
  // the dialog keeps the microphone on
  await record()
  await stopAt(8000)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(4))
  expect(exportFile.mock.calls.map(([file]) => file.name)).toEqual([
    'Screen Recording.webm',
    'Voice Recording.webm',
    'Screen Recording.webm',
    'Voice Recording.ogg',
  ])
  expect(elements()).toHaveLength(0)
})

it('closing the editor lets every device go', async () => {
  await openEditor([], { kind: 'video', width: 1920, height: 1080 })
  await record({ voice: true, camera: true })
  await find('[data-recording]')
  closeEditor()
  await vi.waitFor(() => expect(released()).toEqual([true, true, true]))
  expect(ui.recording).toBeNull()
})
