// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The phone remote's panel in the presenter window (docs/spec/phone-remote.md), with a stand-in
// for the desktop app's preload; the server itself is tested in apps/desktop/electron.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PhoneEvent, PhoneState } from '@gladoffice/platform/phone-remote'
import { editor } from '../../store/editorStore.svelte'
import type { Page } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PresenterView from '../dialogs/PresenterView.svelte'
import { lazyParts } from '../lazy-parts'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))

const drawn: { page: string; number?: number }[] = []
vi.mock('../../export/rasterize', () => ({
  pictureFonts: () => undefined,
  rasterizePage: async (page: Page, _w: number, _h: number, { number }: { number?: number }) => {
    if (number === 3) throw new Error('not drawn')
    drawn.push({ page: page.id, number })
    return new Blob(['jpeg'])
  },
}))

let app: ReturnType<typeof mount> | null = null
let presenter: Window
let hear: ((event: PhoneEvent) => void) | undefined
let refusal: string | undefined
let codes: number
const calls: [string, Record<string, unknown>, Uint8Array?][] = []
const names = () => calls.map(([name]) => name).filter((name) => name !== 'phone_remote_show')
const lastShown = () =>
  calls.filter(([name]) => name === 'phone_remote_show').at(-1)![1].state as PhoneState

const addresses = [
  { name: 'Wi-Fi', address: '192.168.1.20' },
  { name: 'eth0', address: '10.0.0.5' },
]
const desktop = {
  invoke: async (name: string, args: Record<string, unknown>, body?: Uint8Array) => {
    calls.push([name, args, body])
    if (name !== 'phone_remote_start') return
    // as the preload rejects: with the text itself
    if (refusal) throw refusal
    const address = (args.address as string | undefined) ?? addresses[0]!.address
    return { url: `http://${address}:5000/token${++codes}`, address, addresses }
  },
  on: (_: string, listener: typeof hear) => {
    hear = listener
    return () => void (hear = undefined)
  },
}

beforeEach(async () => {
  await lazyParts.phoneRemote.load()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  calls.length = 0
  codes = 0
  refusal = undefined
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [1, 2, 3].map((n) => ({ ...createPage(), notes: `Notes ${n}` }))
  editor.loadDoc(doc)
  editor.setPageIndex(0)
  ui.presenter = true
  presenter = document.body.appendChild(document.createElement('iframe')).contentWindow!
  Object.assign(presenter, { close: () => undefined })
  vi.spyOn(window, 'open').mockReturnValue(presenter)
})
afterEach(() => {
  end()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ui.presenter = false
  document.body.replaceChildren()
})

const end = () => {
  if (app) void unmount(app)
  app = null
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flushSync()
}
const start = async () => {
  app = mount(PresenterView, { target: document.body.appendChild(document.createElement('div')) })
  flushSync()
  await settle()
}
const find = <T extends HTMLElement>(selector: string) =>
  presenter.document.querySelector<T>(selector)
const panel = () => find('[data-phone-remote]')
const click = async (element: HTMLElement | null) => {
  element!.click()
  flushSync()
  await settle()
}
const open = () => click(find('[data-show-phone]'))
const phone = async (event: PhoneEvent) => {
  hear!(event)
  flushSync()
  await settle()
}
const escape = async (target: HTMLElement, repeat = false) => {
  const Key = (presenter as Window & typeof globalThis).KeyboardEvent
  target.dispatchEvent(
    new Key('keydown', { key: 'Escape', repeat, bubbles: true, cancelable: true }),
  )
  flushSync()
  await settle()
}

it('a browser has no Phone remote button', async () => {
  await start()
  expect(find('[data-presenter]')).not.toBeNull()
  expect(find('[data-show-phone]')).toBeNull()
})

it("the panel shows the code and the address, and the phone's commands drive the show", async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  await start()
  expect(calls, 'nothing starts before the press').toEqual([])
  await open()
  const [, { words, state }] = calls.find(([name]) => name === 'phone_remote_start')!
  expect(words).toMatchObject({ lang: 'en-US', dir: 'ltr', next: 'Next', black: 'Black screen' })
  expect(state).toMatchObject({ slide: 'Slide 1 of 3', notes: 'Notes 1', black: false })
  expect(find('[data-phone-address]')!.textContent).toBe('http://192.168.1.20:5000/token1')
  expect(panel()!.querySelector('img')!.src).toMatch(/^data:image\/svg/)
  expect(panel()!.textContent).toContain('every slide, hidden ones too')
  expect(panel()!.textContent).not.toContain('The audience sees this code')
  expect(presenter.document.activeElement).toBe(panel())

  await phone('on')
  expect(panel()!.textContent).toContain('Phone connected')
  // the code is used up and does not stay on a mirrored screen
  expect(panel()!.querySelector('img')).toBeNull()
  expect(find('[data-phone-address]')).toBeNull()
  await phone('next')
  expect(lastShown()).toMatchObject({ slide: 'Slide 2 of 3', notes: 'Notes 2' })
  await phone('black')
  expect(lastShown().black).toBe(true)
  // the first step brings the slide back, as with a key
  await phone('next')
  expect(lastShown()).toMatchObject({ slide: 'Slide 2 of 3', black: false })
  await phone('back')
  expect(lastShown().slide).toBe('Slide 1 of 3')
  await phone('away')
  expect(panel()!.textContent).toContain('The phone is away')
  expect(names()).toEqual(['phone_remote_start'])
})

it('the phone goes to a slide, points at it and gets its picture', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  editor.doc.pages[1]!.hidden = true
  await start()
  await open()
  const [, args] = calls.find(([name]) => name === 'phone_remote_start')!
  const ratio = 1920 / 1080
  expect(args.slides).toEqual([false, true, false].map((hidden) => ({ ratio, hidden })))
  await phone('on')
  await phone('black')
  await phone({ go: 2 })
  expect(lastShown()).toMatchObject({ index: 2, slide: 'Slide 3 of 3', black: false })

  const dots = () =>
    [document, presenter.document].map((one) => {
      const dot = one.querySelector('[data-laser]')
      return dot && [dot.getAttribute('cx'), dot.getAttribute('cy')]
    })
  await phone({ point: [500, 250] })
  expect(dots()).toEqual([
    ['960', '270'],
    ['960', '270'],
  ])
  await phone({ point: null })
  expect(dots()).toEqual([null, null])
  await phone({ point: [500, 250] })
  await phone('away')
  expect(dots(), 'the phone went with the finger down').toEqual([null, null])

  const error = vi.spyOn(console, 'error').mockReturnValue()
  const sent = () => calls.filter(([name]) => name === 'phone_remote_picture')
  await phone({ picture: 0 })
  await vi.waitFor(() => expect(sent()).toHaveLength(1), { timeout: 3_000 })
  await phone({ picture: 2 })
  await vi.waitFor(() => expect(sent()).toHaveLength(2), { timeout: 3_000 })
  expect(drawn).toEqual([{ page: editor.doc.pages[0]!.id, number: 1 }])
  expect(sent().map(([, { slide }, jpeg]) => [slide, jpeg!.length])).toEqual([
    [0, 4],
    [2, 0],
  ])
  expect(error).toHaveBeenCalledOnce()
})

it('a slide that comes in while a picture waits plays first too', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  await start()
  await open()
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
  try {
    const sent = () => calls.filter(([name]) => name === 'phone_remote_picture').length
    await phone({ go: 1 })
    await phone({ picture: 1 })
    await vi.advanceTimersByTimeAsync(600)
    await phone('back')
    await vi.advanceTimersByTimeAsync(600)
    expect(sent()).toBe(0)
    await vi.advanceTimersByTimeAsync(600)
    vi.useRealTimers()
    await vi.waitFor(() => expect(sent()).toBe(1))
  } finally {
    vi.useRealTimers()
  }
})

it("the panel's end stops the server: closed, with Esc, or with the show", async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  await start()
  await open()
  await click(panel()!.querySelector('[aria-label="Close"]'))
  expect(panel()).toBeNull()
  expect(names()).toEqual(['phone_remote_start', 'phone_remote_stop'])
  expect(presenter.document.activeElement).toBe(find('[data-show-phone]'))

  await open()
  await escape(panel()!)
  expect(panel()).toBeNull()
  await escape(find('[data-show-phone]')!, true)
  expect(ui.presenter, 'a held Esc does not go on to end the show').toBe(true)
  expect(names().slice(2)).toEqual(['phone_remote_start', 'phone_remote_stop'])

  // the app ended it itself
  await open()
  await phone('stopped')
  expect(panel()).toBeNull()

  await open()
  calls.length = 0
  end()
  expect(names()).toEqual(['phone_remote_stop'])
  expect(hear).toBeUndefined()
})

it('New code and another network start again', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  await start()
  await open()
  const [wifi, cable] = panel()!.querySelectorAll<HTMLElement>('[role="group"] button')
  expect(wifi!.getAttribute('aria-pressed')).toBe('true')
  await click(cable!)
  expect(find('[data-phone-address]')!.textContent).toBe('http://10.0.0.5:5000/token2')
  expect(presenter.document.activeElement, 'Esc still closes the panel').toBe(panel())
  await phone('on')
  await click(find('[data-phone-new]'))
  expect(find('[data-phone-address]')!.textContent).toBe('http://10.0.0.5:5000/token3')
  expect(panel()!.textContent).not.toContain('Phone connected')
})

it('a refused start says why', async () => {
  vi.stubGlobal('gladofficeDesktop', desktop)
  const error = vi.spyOn(console, 'error').mockReturnValue()
  await start()
  for (const [reason, text] of [
    ['offline', 'Work fully offline is on'],
    ['no-network', 'on no network'],
    ['listen EACCES', 'could not start'],
  ]) {
    refusal = reason
    await open()
    expect(panel()!.querySelector('[role="status"]')!.textContent, reason).toContain(text)
    await open()
  }
  expect(error).toHaveBeenCalledOnce()
  // and can be tried again
  await open()
  refusal = undefined
  await click(find('[data-phone-new]'))
  expect(find('[data-phone-address]')).not.toBeNull()
})
