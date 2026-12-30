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
import { ui } from '../uiState.svelte'
import { PresenterSession } from './presenter-session.svelte'

vi.setConfig({ testTimeout: 60_000 })

const mic = vi.hoisted(() => ({
  refused: null as Error | null,
  released: vi.fn(),
  /** the recorder stops by itself: its microphone is gone */
  lose: () => {},
}))
vi.mock('../video/audio/record', () => ({
  canRecordVoice: () => true,
  openMicrophone: async () => {
    if (mic.refused) throw mic.refused
    return { getTracks: () => [] }
  },
  deniedMicrophone: (e: Error) => e.name === 'NotAllowedError',
  releaseMicrophone: mic.released,
  recordVoice: () => {
    const { promise, resolve } = Promise.withResolvers<Blob>()
    const end = () =>
      resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm;codecs=opus' }))
    mic.lose = end
    return { level: () => 0.5, stop: end, done: promise }
  },
}))
vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({ play() {}, prepare() {}, close() {} }),
  warmSounds: () => {},
}))

let now = 0
beforeAll(stubBrowser)
beforeEach(async () => {
  mic.refused = null
  now = 0
  await openEditor([], { kind: 'deck', width: 1920 })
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
async function start() {
  ui.dialog = 'record-talk'
  ;(await find('[data-talk-record]')).click()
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
    // the codec's name is left out, so a file keeps the voice as a medium of its own
    voice: 'data:audio/webm;base64,AQID',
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

it('a microphone that goes away keeps what was recorded', async () => {
  await start()
  now = 1500
  mic.lose()
  const mark = await find('.present-mode [data-talk-mark] [role="status"]')
  expect(mark.textContent).toContain('What was recorded is kept')
  // the show goes on, the recording does not
  expect(ui.presenting).toBe(true)
  key(' ', 3000)
  key('Escape', 4000)
  expect(await recorded()).toMatchObject({ duration: 1500, slides: [{ page: 'a', at: 0 }] })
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
    ['slide', 'a', false],
    ['click'],
    ['slide', 'b', false],
    ['fired', 'key'],
    ['slide', 'a', true],
  ])
})

it('without the microphone nothing starts and the dialog says why', async () => {
  mic.refused = Object.assign(new Error('no'), { name: 'NotAllowedError' })
  ui.dialog = 'record-talk'
  ;(await find('[data-talk-record]')).click()
  const alert = await find('[data-record-talk] [role="alert"]')
  expect(alert.textContent).toContain('Microphone access was denied')
  expect([ui.presenting, ui.talk]).toEqual([false, null])
})
