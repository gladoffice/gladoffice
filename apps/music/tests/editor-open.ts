// SPDX-License-Identifier: Apache-2.0
// The music editor component mounted in jsdom with a stand-in player, shared by editor.test.ts
// and editor-keys.test.ts. Each test file mocks the notation font itself (vi.mock is per file).
/// <reference types="node" />
import { afterEach, beforeAll, expect, vi } from 'vitest'
import { flushSync, type ComponentProps } from 'svelte'
import { createClassComponent } from 'svelte/legacy'
import { newScore, type MusicDoc } from '@gladoffice/music-core'
import MusicEditor from '../src/MusicEditor.svelte'
import { MusicController } from '../src/controller.svelte'
import type { Player } from '../src/player.svelte'
import { en, type MusicStrings } from '../src/strings'

const mounted: { $destroy: () => void }[] = []

/** takes down every editor mounted so far */
export function unmountAll() {
  for (const component of mounted.splice(0)) component.$destroy()
  document.body.replaceChildren()
}

/** the canvas metrics jsdom lacks, and every mounted editor taken down after each test */
export function setupEditor() {
  beforeAll(() => {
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

  afterEach(async () => {
    unmountAll()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
}

export function score(): MusicDoc {
  const doc = newScore()
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.tracks.push({ ...structuredClone(doc.tracks[0]!), id: 'low', name: 'Low melody' })
  doc.sections[0]!.bars = [60, 64, 67].map((pitch) => ({
    notes: {
      melody: [pitch, pitch + 1, pitch + 2, pitch + 3].map((p) => ({ pitch: p, dur: { base: 4 } })),
      low: [{ pitch: 48, dur: { base: 1 } }],
    },
  }))
  return doc
}

/** `measured: false`: the score area has no size until the test calls `resize` */
export async function open(doc = score(), suppliedPlayer?: Player, measured = true) {
  const observers: ((entries: { contentRect: { width: number; height?: number } }[]) => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(
        private callback: (entries: { contentRect: { width: number; height?: number } }[]) => void,
      ) {
        observers.push(callback)
      }
      observe(target?: Element) {
        // Svelte's own size bindings look at the target
        if (measured) this.callback([{ contentRect: { width: 960 }, target } as never])
      }
      unobserve() {}
      disconnect() {}
    },
  )
  const host = document.body.appendChild(document.createElement('div'))
  const controller = new MusicController(doc)
  const play = vi.fn(async () => {})
  const player =
    suppliedPlayer ??
    ({
      playing: false,
      rendering: false,
      // the tab is in front (docs/spec/shell.md, Background tabs rest)
      front: true,
      duration: 12,
      lastRender: null,
      position: () => 0,
      play,
      stop: vi.fn(),
      setLoop: vi.fn(),
      setMetronome: vi.fn(),
    } as unknown as Player)
  const component = createClassComponent({
    component: MusicEditor,
    target: host,
    props: {
      controller,
      player,
      lang: 'en',
      strings: en as MusicStrings,
      accompaniment: true,
      onAccompaniment: (value: boolean): void => {
        component.$set({ accompaniment: value })
      },
      onOpen: () => {},
      onSave: () => {},
      onSaveAs: () => {},
      onExport: async () => {},
      onImport: async () => {},
      audioFormats: [],
      onOpenExample: async () => {},
    } as ComponentProps<typeof MusicEditor>,
  })
  mounted.push(component)
  flushSync()
  // the first open loads VexFlow and the notation font cold: on a loaded machine that
  // takes longer than waitFor's default second
  if (measured)
    await vi.waitFor(() => expect(host.querySelector('.music-bar-number')).not.toBeNull(), {
      timeout: 15_000,
    })
  const surface = host.querySelector<HTMLElement>('.music-score')!
  const key = (key: string, options: KeyboardEventInit = {}, target = surface) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    target.dispatchEvent(event)
    flushSync()
    return event
  }
  /** the browser closes a popover (Escape, a press outside) and fires its toggle event */
  const dismiss = (popover: HTMLElement) => {
    popover.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' }))
    flushSync()
  }
  const button = (title: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.title === title ||
        b.getAttribute('aria-label') === title ||
        b.textContent?.trim() === title,
    )!
  const pick = (index: number) => {
    host.querySelectorAll<HTMLButtonElement>('.music-bar-number')[index]!.click()
    flushSync()
  }
  /** 100 % instead of Fit width (up to 100 %), for tests of what is drawn at 100 % */
  const actualSize = async () => {
    await vi.waitFor(() => expect(host.querySelector('[data-zoom-percent]')).not.toBeNull())
    key('1', { code: 'Digit1', ctrlKey: true, altKey: true })
  }
  /** the score area takes a new width, and a height (a window resize) */
  const resize = (width: number, height?: number) => {
    for (const callback of observers) callback([{ contentRect: { width, height } }])
    flushSync()
  }
  return {
    actualSize,
    host,
    controller,
    play,
    resize,
    update: component.$set.bind(component),
    surface,
    key,
    dismiss,
    button,
    pick,
  }
}
