// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The phone remote in Present, without presenter view (docs/spec/phone-remote.md).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PhoneEvent, PhoneState } from '@gladoffice/platform/phone-remote'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import PresentMode from '../dialogs/PresentMode.svelte'
import { lazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))

let app: ReturnType<typeof mount> | null = null
let hear: ((event: PhoneEvent) => void) | undefined
let state: PhoneState
const calls: string[] = []
const desktop = {
  invoke: async (name: string, args: { state: PhoneState }) => {
    if (args?.state) state = args.state
    if (name !== 'phone_remote_show') calls.push(name)
    if (name !== 'phone_remote_start') return
    const address = '192.168.1.20'
    return { url: `http://${address}:5000/token`, address, addresses: [{ name: 'a', address }] }
  },
  on: (_: string, listener: typeof hear) => {
    hear = listener
    return () => void (hear = undefined)
  },
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flushSync()
}
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)
const panel = () => find('[data-phone-remote]')
const press = async () => {
  find('[data-show-phone]')!.click()
  flushSync()
  await settle()
}
const phone = async (event: PhoneEvent) => {
  hear!(event)
  flushSync()
  await settle()
}
const key = (target: EventTarget, key: string, repeat = false) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true }))
  flushSync()
}
const present = () => {
  app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
  flushSync()
}

beforeEach(async () => {
  await lazyParts.presentPhone.load()
  calls.length = 0
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [1, 2, 3].map((n) => ({ ...createPage(), notes: `Notes ${n}` }))
  editor.loadDoc(doc)
  editor.setPageIndex(0)
  ui.presenting = true
})
afterEach(() => {
  if (app) void unmount(app)
  app = null
  ui.presenting = false
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('a browser has no Phone remote button in Present', () => {
  present()
  expect(find('[data-show-mute]')).not.toBeNull()
  expect(find('[data-show-phone]')).toBeNull()
})

it('in Present the panel goes out of sight once the phone is in, and the remote goes on', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  present()
  expect(calls).toEqual([])
  await press()
  expect(panel()!.hidden).toBe(false)
  expect(document.activeElement).toBe(panel())
  expect(panel()!.textContent).toContain('The audience sees this code')
  expect(state).toMatchObject({ index: 0, notes: 'Notes 1', elapsed: '0:00' })
  panel()!.click()
  expect(state.index, 'a click in the panel turns no slide').toBe(0)

  await phone('on')
  expect(panel()!.hidden).toBe(true)
  expect(document.activeElement).toBe(find('.present-mode'))
  await phone('next')
  expect(state).toMatchObject({ index: 1, notes: 'Notes 2' })
  await phone('black')
  await phone('back')
  expect(state, 'the slide comes back first').toMatchObject({ index: 1, black: false })
  await phone({ go: 2 })
  expect(state.index).toBe(2)
  await phone({ point: [500, 500] })
  expect(find('[data-laser]')!.getAttribute('cx')).toBe('960')
  await phone({ point: null })

  await phone('next')
  expect(state.slide).toBe('End of slides')
  await phone('back')
  expect(state.slide).toBe('Slide 3 of 3')

  // the button brings the panel back and puts it away; the server runs all the time
  await press()
  expect(panel()!.hidden).toBe(false)
  expect(panel()!.textContent).toContain('Phone connected')
  await press()
  expect(panel()!.hidden).toBe(true)
  expect(calls).toEqual(['phone_remote_start'])
})

it('in Present, Esc in the panel ends the remote and not the show, and the end of the show ends both', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  present()
  await press()
  key(panel()!, 'ArrowRight')
  expect(state.index, "the panel's keys are its own").toBe(0)
  key(panel()!, 'Escape')
  await settle()
  expect(panel()).toBeNull()
  key(window, 'Escape', true)
  expect(ui.presenting, 'the same Esc, still held').toBe(true)
  expect(calls).toEqual(['phone_remote_start', 'phone_remote_stop'])

  // before a phone is in, the button closes it too
  await press()
  await press()
  expect(panel()).toBeNull()
  await press()
  calls.length = 0
  void unmount(app!)
  app = null
  expect(calls).toEqual(['phone_remote_stop'])
})
