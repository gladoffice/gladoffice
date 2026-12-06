// SPDX-License-Identifier: Apache-2.0
// The music editor mounted through its editor contract in jsdom, for the command tests
// (panel-controls.test.ts, commands.test.ts). Each test file mocks the notation font itself.
import { afterEach, beforeAll, expect, vi } from 'vitest'
import { flushSync } from 'svelte'
import { pick } from './select-helpers'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { parseMusicFile, serializeText, type MusicDoc } from '@gladoffice/music-core'
import { mountEditor } from '../src/index'
import { starterScore } from '../src/starter'
import { en } from '../src/strings'

export function setup() {
  beforeAll(() => {
    // jsdom has no layout: every observed box is 960 px wide
    globalThis.ResizeObserver ??= class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ target, contentRect: { width: 960, height: 600 } } as unknown as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        )
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    HTMLCanvasElement.prototype.getContext = (() => ({
      font: '',
      measureText: (text: string) => ({
        width: text.length * 10,
        actualBoundingBoxAscent: 8,
        actualBoundingBoxDescent: 2,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 10,
        fontBoundingBoxAscent: 10,
        fontBoundingBoxDescent: 3,
      }),
    })) as unknown as HTMLCanvasElement['getContext']
  })
  afterEach(() => {
    document.body.replaceChildren()
    localStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
}

/** The starter with a written melody: C D E F in every bar. */
export function song(): MusicDoc {
  const doc = starterScore('Song')
  for (const bar of doc.sections[0]!.bars)
    bar.notes.melody = [60, 62, 64, 65].map((pitch) => ({ pitch, dur: { base: 4 as const } }))
  return doc
}

const file = (doc: MusicDoc): OfficeFile => ({
  id: 'f1',
  name: 'song.gladmusic',
  bytes: new TextEncoder().encode(serializeText(doc)),
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
})

export async function open(doc: MusicDoc = song(), extra: Partial<EditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const ctx: EditorContext = {
    file: file(doc),
    lang: 'en',
    platform: { dialogs: { alert: vi.fn(async () => {}) } } as unknown as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...extra,
  }
  const handle = await mountEditor(host, ctx)
  flushSync()
  // VexFlow and the notation font load cold on first use
  await vi.waitFor(
    () => expect(host.querySelectorAll('.music-bar-number').length).toBeGreaterThan(1),
    { timeout: 15_000 },
  )
  const saved = async () => parseMusicFile((await handle.save()).bytes)
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    host.querySelector<HTMLButtonElement>(`button[title="${label}"]`) ??
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!
  const click = (label: string) => {
    const found = button(label)
    expect(found, label).toBeTruthy()
    flushSync(() => found.click())
  }
  const tab = (label: string) =>
    flushSync(() =>
      [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        .find((b) => b.textContent === label)!
        .click(),
    )
  /** the control of the panel field whose label reads `label`, within `scope` */
  const field = <T extends HTMLElement = HTMLInputElement>(
    label: string,
    scope: ParentNode = host,
  ) =>
    [...scope.querySelectorAll('label, .music-field')]
      .find((l) => l.querySelector('span')?.textContent?.trim() === label)!
      .querySelector<T & HTMLElement>('input, select, [role="combobox"]')!
  /**
   * a value typed or chosen, then the control's change event; the shared Select (its
   * combobox trigger) has its list opened and the row picked, as the user does
   */
  const change = (
    control: HTMLInputElement | HTMLSelectElement | HTMLButtonElement,
    value: string | boolean,
  ) => {
    if (control instanceof HTMLButtonElement) return pick(control, String(value))
    flushSync(() => {
      if (typeof value === 'boolean') (control as HTMLInputElement).checked = value
      else control.value = value
      control.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  const surface = () => host.querySelector<HTMLElement>('.music-score')!
  const key = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    surface().dispatchEvent(event)
    flushSync()
    return event
  }
  const barNumbers = () => [...host.querySelectorAll<HTMLButtonElement>('.music-bar-number')]
  /** a track row of the Tracks tab, its Track settings opened */
  const row = (track: string, settings = false) => {
    const found = host.querySelector(`.music-track[data-track="${track}"]`)!
    const toggle = found.querySelector<HTMLButtonElement>(
      `button[aria-label="${en.trackSettings}"]`,
    )!
    if (settings && toggle.getAttribute('aria-expanded') !== 'true') flushSync(() => toggle.click())
    return host.querySelector(`.music-track[data-track="${track}"]`)!
  }
  return {
    host,
    ctx,
    handle,
    saved,
    button,
    click,
    tab,
    field,
    change,
    key,
    surface,
    barNumbers,
    row,
  }
}
