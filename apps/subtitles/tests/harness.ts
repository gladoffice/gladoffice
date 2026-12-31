// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor mounted in jsdom, for this folder's tests.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

export const subtitleFile = (text: string | Uint8Array, name = 'film.srt'): OfficeFile => ({
  id: name,
  name,
  bytes: typeof text === 'string' ? new TextEncoder().encode(text) : text,
  mimeType: '',
  lastModified: 1,
})

const stamp = (seconds: number) => `${new Date(seconds * 1000).toISOString().slice(11, 19)},000`

/** an SRT of a cue every two seconds, one second long: "Cue 1", "Cue 2", … */
export const srt = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `${i + 1}\n${stamp(2 * i)} --> ${stamp(2 * i + 1)}\nCue ${i + 1}\n`,
  ).join('\n')

export const ui: { host: HTMLElement; handle: EditorHandle; ctx: EditorContext } = {
  host: undefined!,
  handle: undefined!,
  ctx: undefined!,
}

export async function open(file?: OfficeFile, extra: Partial<EditorContext> = {}) {
  ui.host = document.body.appendChild(document.createElement('div'))
  ui.ctx = {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onPlaying: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...extra,
  }
  ui.handle = await mountEditor(ui.host, ui.ctx)
  opened = true
  flushSync()
}

let opened = false
/** closes the editor that is open */
export function close() {
  if (opened) ui.handle.dispose()
  opened = false
}

export const one = <T extends HTMLElement = HTMLElement>(selector: string) =>
  ui.host.querySelector<T>(selector)!
export const rows = () => [...ui.host.querySelectorAll<HTMLElement>('[data-su-cue]')]
export const chosen = () =>
  rows().filter((row) => row.getAttribute('aria-selected') === 'true').length
export const text = () => one<HTMLTextAreaElement>('[data-command="cue.text"]')

/** a control by its `data-command`, in the row or in the Edit and Timing menus */
export function click(command: string) {
  const find = () => one<HTMLButtonElement>(`[data-command="${command}"]`)
  for (const menu of ['menu.edit', 'menu.timing']) {
    if (find()) break
    one<HTMLButtonElement>(`[data-command="${menu}"]`).click()
    flushSync()
  }
  expect(find(), command).toBeTruthy()
  find().click()
  flushSync()
}

export function press(key: string, init: KeyboardEventInit = {}, at = one('[data-su-table]')) {
  at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  flushSync()
}

export function type(value: string) {
  text().value = value
  text().setSelectionRange(value.length, value.length)
  text().dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}

export async function dialog(name: string): Promise<HTMLElement> {
  // the first dialog loads its code, which takes seconds on a busy computer
  await vi.waitFor(() => expect(one(`[data-su-dialog="${name}"]`)).toBeTruthy(), {
    timeout: 10_000,
  })
  return one(`[data-su-dialog="${name}"]`)
}

export const written = async (options?: Parameters<EditorHandle['save']>[0]) =>
  new TextDecoder().decode((await ui.handle.save(options)).bytes)

/** the height every measured element has; jsdom lays nothing out */
const HEIGHT = 440

export function setup() {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT)
  })
  afterEach(() => {
    close()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
}
