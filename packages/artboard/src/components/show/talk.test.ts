// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Record the presentation (docs/spec/editors/design-slide-tools.md, Record a talk): the dialog,
// the show it starts and what it keeps.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ElementAnimation } from '../../types'
import { createPage, createShape } from '../../utils/factory'
import { closeEditor, openEditor, stubBrowser } from '../test-editor'
import { overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { showToast } from '@gladoffice/ui/toast-bus'
import { FakeRecorder, fakeRecorder, fakeStream } from '../../talk/fake-recorder'
import { PresenterSession } from './presenter-session.svelte'

vi.setConfig({ testTimeout: 60_000 })

/** what the browser answers when it is asked for a device */
const devices = {
  refused: null as Error | null,
  asked: [] as MediaStreamConstraints[],
  opened: [] as ReturnType<typeof fakeStream>[],
}
const getUserMedia = async (asked: MediaStreamConstraints) => {
  devices.asked.push(asked)
  if (devices.refused) throw devices.refused
  const device = fakeStream(asked.video ? 'video' : 'audio')
  devices.opened.push(device)
  return device.stream
}
/** the last clip's microphone or camera goes away */
const lose = (kind: 'audio' | 'video') =>
  FakeRecorder.made
    .filter((r) => r.mimeType.startsWith(kind))
    .at(-1)!
    .stop()
vi.mock('@gladoffice/ui/toast-bus', async (original) => ({
  ...(await original<typeof import('@gladoffice/ui/toast-bus')>()),
  showToast: vi.fn(),
}))
vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({ play() {}, prepare() {}, close() {} }),
  warmSounds: () => {},
}))

const openNew = vi.fn()
let now = 0
beforeAll(stubBrowser)
beforeEach(async () => {
  Object.assign(devices, { refused: null, asked: [], opened: [] })
  fakeRecorder()
  vi.stubGlobal('navigator', {
    ...navigator,
    language: 'en',
    mediaDevices: {
      getUserMedia,
      enumerateDevices: async () => [
        { kind: 'audioinput', deviceId: 'mic', label: 'Mic' },
        { kind: 'videoinput', deviceId: 'one', label: 'Front' },
        { kind: 'videoinput', deviceId: 'two', label: 'Back' },
      ],
    },
  })
  now = 0
  openNew.mockClear()
  await openEditor([], { kind: 'deck', width: 1920, context: { openNew } })
  const fade: ElementAnimation = {
    effect: 'fade',
    trigger: 'click',
    duration: 0,
    delay: 0,
    order: 0,
  }
  editor.mapDocument((d) => {
    d.pages = ['a', 'b', 'c'].map((id) => ({ ...createPage(), id }))
    d.pages[0]!.elements = [createShape({ id: 'box', animation: fade })]
    d.pages[1]!.elements = [
      createShape({ id: 'key' }),
      createShape({ id: 'door', animation: { ...fade, clickOn: 'key' } }),
    ]
  })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => {
  closeEditor()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** the dialog and the show load when they are first shown */
const LOADED = { timeout: 20_000 }
const find = <T extends HTMLElement>(selector: string) =>
  vi.waitFor(() => {
    flushSync()
    const node = document.querySelector<T>(selector)
    if (!node) throw new Error(`no ${selector}`)
    return node
  }, LOADED)
const key = (k: string, at: number, init: KeyboardEventInit = {}) => {
  now = at
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ...init }))
  flushSync()
}
async function start({ camera = false, press = '[data-talk-record]' } = {}) {
  ui.dialog = 'record-talk'
  const button = await find(press)
  if (camera) {
    ;(await find('[data-talk-camera]')).click()
    await find('[data-talk-preview]')
  }
  button.click()
  await find('.present-mode [data-talk-mark]')
}
const recorded = () =>
  vi.waitFor(() => {
    flushSync()
    expect(editor.doc.recording).toBeDefined()
    return editor.doc.recording!
  })

it("the show's slides, clicks and black screens are recorded with their times", async () => {
  await start()
  key(' ', 1000)
  key('b', 2000)
  key('b', 2500)
  key(' ', 3000)
  now = 3500
  document.querySelector<HTMLElement>('.present-mode [data-el-id="key"]')!.click()
  key('ArrowLeft', 4000)
  key('End', 5000)
  // past the last slide: the black end of the show
  key(' ', 6000)
  key(' ', 7000)
  expect(ui.presenting).toBe(false)
  expect(await recorded()).toEqual({
    duration: 7000,
    // the codec's name is left out, so a file keeps each clip as a medium of its own
    voice: [
      { src: 'data:audio/webm;base64,AA==', at: 0, duration: 3000 },
      { src: 'data:audio/webm;base64,AQ==', at: 3000, duration: 1000 },
      { src: 'data:audio/webm;base64,Ag==', at: 4000, duration: 1000 },
      { src: 'data:audio/webm;base64,Aw==', at: 5000, duration: 2000 },
    ],
    slides: [
      { page: 'a', at: 0, clicks: [1000] },
      { page: 'b', at: 3000, on: [{ at: 3500, id: 'key' }] },
      { page: 'a', at: 4000, back: true },
      { page: 'c', at: 5000, back: true },
    ],
    screens: [
      { at: 2000, end: 2500, color: 'black' },
      { at: 6000, end: 7000, color: 'black' },
    ],
  })
  // the dialog comes back with what can be done with it; one undo takes the recording away
  await find('[data-talk-export]')
  editor.undo()
  expect(editor.doc.recording).toBeUndefined()
})

it('the pen and the laser are recorded on their slides', async () => {
  await start()
  const layer = () => document.querySelector<SVGSVGElement>('.present-mode [data-show-ink]')!
  const point = (type: string, at: number, x: number, y: number) => {
    now = at
    const svg = layer()
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 960, 540)
    svg.setPointerCapture = () => {}
    svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    flushSync()
  }
  key('p', 500, { ctrlKey: true })
  point('pointerdown', 1000, 10, 20)
  point('pointermove', 1200, 30, 20)
  point('pointerup', 1400, 30, 20)
  key('e', 1800)
  key('i', 1810, { ctrlKey: true })
  point('pointerdown', 1820, 10, 20)
  point('pointerup', 1900, 10, 20)
  key('l', 2000, { ctrlKey: true })
  point('pointermove', 2100, 100, 100)
  point('pointermove', 2110, 101, 100)
  point('pointermove', 2120, 102, 100)
  // it rests, moves again, and stays behind with its slide
  point('pointermove', 2500, 110, 100)
  key('End', 3000)
  key('Escape', 4000)
  key('Escape', 4000)
  const { ink, laser } = await recorded()
  expect(ink).toEqual([
    { page: 'a', at: 1000, end: 1400, gone: 1800, d: 'M20 40 L20 40 L60 40' },
    { page: 'a', at: 1820, end: 1900, d: 'M20 40 L20 40', highlighter: true },
  ])
  // the recording keeps the ink: the slides are not asked about
  expect(overlays.dialog?.title).not.toBe('Keep your ink annotations?')
  expect(laser).toEqual([
    [
      [2100, 200, 200],
      [2120, 204, 200],
      [2450, 204, 200],
      [2500, 220, 200],
      [2950, 220, 200],
      [3000, 220, 200],
    ],
  ])
})

it('a microphone that goes away keeps what was recorded', async () => {
  await start()
  // there before its words, or they are not read
  const mark = await find('.present-mode [data-talk-mark] [role="status"]')
  expect(mark.textContent).toBe('')
  expect((await find('[data-talk-mark] .time')).getAttribute('role')).toBe('timer')
  now = 1500
  lose('audio')
  flushSync()
  expect(mark.textContent).toContain('What was recorded is kept')
  // the show goes on, the recording does not
  expect(ui.presenting).toBe(true)
  key(' ', 3000)
  key('Escape', 4000)
  expect(await recorded()).toMatchObject({ duration: 1500, slides: [{ page: 'a', at: 0 }] })
})

it('the camera is asked for only when its box is checked, and goes off with the dialog', async () => {
  ui.dialog = 'record-talk'
  const box = await find<HTMLInputElement>('[data-talk-camera]')
  expect([box.checked, devices.asked]).toEqual([false, []])
  box.click()
  await find('[data-talk-preview]')
  expect(devices.asked).toMatchObject([{ video: { width: { ideal: 640 } } }])
  expect(devices.asked[0]).not.toHaveProperty('audio')
  expect(document.querySelector('[data-record-talk]')!.textContent).toMatch(/4 MB a minute/)
  // two cameras: a list
  await find('[data-talk-device]')
  ui.dialog = null
  flushSync()
  expect(devices.opened[0]!.released).toHaveBeenCalled()

  devices.refused = new DOMException('no', 'NotAllowedError')
  ui.dialog = 'record-talk'
  const again = await find<HTMLInputElement>('[data-talk-camera]')
  expect(again.checked).toBe(false)
  again.click()
  const alert = await find('[data-record-talk] [role="alert"]')
  expect(alert.textContent).toContain('Camera access was denied')
  expect(again.checked).toBe(false)
})

it("the camera's picture is shown while recording and kept", async () => {
  await start({ camera: true })
  const shown = await find<HTMLVideoElement>('.present-mode video[data-talk-camera]')
  expect(shown.srcObject).toBe(devices.opened[0]!.stream)
  key(' ', 1000)
  key(' ', 2000)
  now = 2500
  lose('video')
  flushSync()
  // the talk goes on without it
  const mark = await find('.present-mode [data-talk-mark] [role="status"]')
  expect(mark.textContent).toContain('The camera picture stopped')
  expect(document.querySelector('.present-mode video[data-talk-camera]')).toBeNull()
  key('Escape', 4000)
  const { duration, camera, voice } = await recorded()
  expect(duration).toBe(4000)
  expect(camera).toMatchObject({
    clips: [
      { at: 0, duration: 2000 },
      { at: 2000, duration: 500 },
    ],
  })
  expect(camera!.clips[0]!.src).toMatch(/^data:video\/webm;base64,/)
  expect(voice).toHaveLength(2)

  // how it is shown, each an undo step
  const look = await find('[data-talk-look]')
  const pick = (list: string, name: string) => {
    look.querySelector<HTMLElement>(list)!.click()
    flushSync()
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent!.trim() === name,
    )!
    option.click()
    flushSync()
  }
  look.querySelector<HTMLElement>('[role="switch"]')!.click()
  pick('[data-talk-corner]', 'Custom')
  expect(editor.doc.recording!.camera!.place).toHaveLength(2)
  expect(look.querySelectorAll('input[type="range"]')).toHaveLength(2)
  pick('[data-talk-corner]', 'Bottom right')
  pick('[data-talk-shape]', 'Heart')
  expect(editor.doc.recording!.camera).toMatchObject({
    shape: 'heart',
    hidden: [editor.page.id],
  })
  expect(editor.doc.recording!.camera).not.toHaveProperty('place')
  editor.undo()
  expect(editor.doc.recording!.camera).not.toHaveProperty('shape')
  flushSync()
  ;(await find('[data-talk-remove-camera]')).click()
  expect(editor.doc.recording).not.toHaveProperty('camera')
  expect(editor.doc.recording!.voice).toHaveLength(2)
})

it('a talk recorded anew keeps the place of its own the camera picture had', async () => {
  const look = { place: [0.5, 0.25] as [number, number], size: 'large' as const }
  editor.mapDocument((d) => {
    d.recording = {
      duration: 1000,
      slides: [{ page: 'a', at: 0 }],
      camera: {
        ...look,
        hidden: ['a'],
        clips: [{ src: 'data:video/webm;base64,AAAA', at: 0, duration: 1000 }],
      },
    }
  })
  await start({ camera: true })
  expect(ui.talk!.camera!.look).toEqual(look)
})

it('a slide is recorded again', async () => {
  await start()
  key(' ', 1000)
  key(' ', 2000)
  key(' ', 5000)
  key('Escape', 9000)
  const first = await recorded()
  expect(first.slides.map((s) => [s.page, s.at])).toEqual([
    ['a', 0],
    ['b', 2000],
    ['c', 5000],
  ])
  editor.setPageIndex(1)
  flushSync()
  now = 20_000
  await start({ press: '[data-talk-again]' })
  // left, the slide is recorded and the show ends
  key(' ', 21_000)
  await vi.waitFor(() => {
    flushSync()
    expect(ui.presenting).toBe(false)
    expect(editor.doc.recording).not.toBe(first)
  })
  expect(editor.pageIndex).toBe(1)
  const made = editor.doc.recording!
  expect(made.duration).toBe(7000)
  expect(made.slides.map((s) => [s.page, s.at])).toEqual([
    ['a', 0],
    ['b', 2000],
    ['c', 3000],
  ])
  expect(made.voice!.map((c) => [c.at, c.duration])).toEqual([
    [0, 2000],
    [2000, 1000],
    [3000, 4000],
  ])
  editor.undo()
  expect(editor.doc.recording).toBe(first)
})

it('a slide left at once, or without a sound, keeps what was recorded before', async () => {
  await start()
  key('Escape', 4000)
  const first = await recorded()
  await start({ press: '[data-talk-again]' })
  key('Escape', 4100)
  const told = (times: number) =>
    vi.waitFor(() => {
      const nothing = vi.mocked(showToast).mock.calls.filter(([s]) => s === 'Nothing was recorded.')
      expect(nothing).toHaveLength(times)
    })
  await told(1)
  expect(editor.doc.recording).toBe(first)
  // its microphone gone, the show still ends where the slide does
  await start({ press: '[data-talk-again]' })
  lose('audio')
  key(' ', 6000)
  key(' ', 7000)
  expect(ui.presenting).toBe(false)
  await told(2)
  expect(editor.doc.recording).toBe(first)
})

it('Play shows the talk over the window and comes back', async () => {
  await start()
  key('Escape', 4000)
  await recorded()
  ;(await find('[data-talk-play]')).click()
  await find('[data-play-full-screen] [data-preview-stage]')
  expect(ui.playDoc).toMatchObject({ kind: 'video' })
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await vi.waitFor(() => {
    flushSync()
    expect([ui.presenting, ui.playDoc]).toEqual([false, null])
  })
})

it('Open as a video is busy until the clips are cut, and not stopped by one that cannot be', async () => {
  await start()
  key('Escape', 4000)
  await recorded()
  const open = await find<HTMLButtonElement>('[data-talk-open]')
  open.click()
  flushSync()
  expect([open.disabled, open.ariaBusy ?? open.getAttribute('aria-busy')]).toEqual([true, 'true'])
  await vi.waitFor(() => expect(openNew).toHaveBeenCalledOnce(), LOADED)
  flushSync()
  expect(ui.dialog).toBeNull()
})

it('presenter view records the same', () => {
  const heard: unknown[] = []
  const say =
    (what: string) =>
    (...args: unknown[]) =>
      heard.push([what, ...args])
  ui.talk = { slide: say('slide'), click: say('click'), fired: say('fired') } as never
  const session = new PresenterSession(() => {})
  session.arrive()
  session.forward()
  session.forward()
  const at = Object.assign(document.createElement('div'), { textContent: 'key' })
  at.setAttribute('data-el-id', 'key')
  session.follow({ target: at } as never)
  session.moves.previous()
  session.close()
  ui.talk = null
  expect(heard).toEqual([
    ['slide', 'a', { back: false, zoom: false }],
    ['click'],
    ['slide', 'b', { back: false, zoom: false }],
    ['fired', 'key'],
    ['slide', 'a', { back: true, zoom: false }],
  ])
})

it('without the microphone nothing starts and the dialog says why', async () => {
  devices.refused = new DOMException('no', 'NotAllowedError')
  ui.dialog = 'record-talk'
  ;(await find('[data-talk-record]')).click()
  const alert = await find('[data-record-talk] [role="alert"]')
  expect(alert.textContent).toContain('Microphone access was denied')
  expect([ui.presenting, ui.talk]).toEqual([false, null])
})

it('ink drawn after the microphone went away is asked about when the show ends', async () => {
  await start()
  lose('audio')
  await vi.waitFor(() => expect(ui.talk!.lost).toBe(true))
  key('p', 500, { ctrlKey: true })
  const svg = document.querySelector<SVGSVGElement>('.present-mode [data-show-ink]')!
  svg.getBoundingClientRect = () => new DOMRect(0, 0, 960, 540)
  svg.setPointerCapture = () => {}
  for (const type of ['pointerdown', 'pointerup'])
    svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 10, clientY: 20 }))
  key('Escape', 1000)
  key('Escape', 1000)
  expect(overlays.dialog?.title).toBe('Keep your ink annotations?')
})
