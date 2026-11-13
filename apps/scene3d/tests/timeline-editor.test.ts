// SPDX-License-Identifier: Apache-2.0
// The timeline in the editor (docs/spec/scene3d.md, Phase 2: animation › Timeline): the
// toolbar toggle, the lazy mount under the viewport, the forwarded keys and Auto key, on a
// real SceneDoc with the fake view of fake-doc.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { FakeView } from './fake-doc'

let nextDoc: SceneDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? SceneDoc.create(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})
// counts the loads of the timeline module (the editor's `import('./timeline')`)
const loads = vi.hoisted(() => ({ timeline: 0 }))
vi.mock('../src/timeline', async (importOriginal) => {
  loads.timeline++
  return importOriginal()
})

const { mountEditor } = await import('../src/index')

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: SceneDoc

async function open() {
  host = document.body.appendChild(document.createElement('div'))
  doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box', name: 'Box' } }])
  doc.markSaved()
  nextDoc = doc
  const context: EditorContext = {
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  handle = await mountEditor(host, context)
  flushSync()
}

async function settle() {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await tick()
  }
  flushSync()
}

/** the timeline module loads with `import()`: wait for its panel */
async function opened() {
  await vi.waitFor(() => {
    if (!host.querySelector('[data-testid="timeline"]')) throw new Error('not mounted yet')
  }, 10_000)
  await settle()
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)
const toggle = () => $<HTMLButtonElement>('[data-testid="s3-timeline"]')!
const timelineHost = () => $('[data-testid="timeline-host"]')!
function key(key: string, options: { mod?: boolean } = {}) {
  host.querySelector('.s3-editor')!.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ctrlKey: Boolean(options.mod && !IS_MAC),
      metaKey: Boolean(options.mod && IS_MAC),
    }),
  )
  flushSync()
}
function field(section: string, label: string) {
  const box = [...host.querySelectorAll('section')].find(
    (s) => s.querySelector('h3')?.textContent === section,
  )!
  const scrub = [...box.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!
  return document.getElementById(scrub.htmlFor) as HTMLInputElement
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  handle?.dispose()
  handle = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

describe('the timeline in the editor', () => {
  it('the timeline opens from the toolbar and stays out of the first open', async () => {
    await open()
    // the editor's first open has neither the panel nor its module
    expect(loads.timeline).toBe(0)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(timelineHost().hidden).toBe(true)
    expect($('[data-testid="timeline"]')).toBeNull()

    toggle().click()
    await opened()
    expect(loads.timeline).toBe(1)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(timelineHost().hidden).toBe(false)
    expect(timelineHost().style.height).toBe('220px')
    const panel = $('[data-testid="timeline"]')!
    expect(panel).not.toBeNull()

    // Space from the editor plays and pauses the open timeline
    key(' ')
    expect(panel.querySelector('[data-testid="tl-play"]')!.getAttribute('aria-label')).toBe('Pause')
    key(' ')
    expect(panel.querySelector('[data-testid="tl-play"]')!.getAttribute('aria-label')).toBe('Play')

    // closed, it is hidden and keeps its state; a second open mounts nothing new
    toggle().click()
    await settle()
    expect(timelineHost().hidden).toBe(true)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    toggle().click()
    await settle()
    expect(host.querySelectorAll('[data-testid="timeline"]')).toHaveLength(1)

    // the handle resizes it between 120 px and 60 % of the editor
    const separator = $('[data-testid="timeline-resize"]')!
    separator.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }),
    )
    for (let i = 0; i < 5; i++)
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }),
      )
    flushSync()
    expect(timelineHost().style.height).toBe('120px')
  })

  it('an edit with auto key on sets a key in the same undo step', async () => {
    await open()
    toggle().click()
    await opened()
    $<HTMLButtonElement>('[data-testid="tl-autokey"]')!.click()
    // the playhead at 1 s
    key('.')
    for (let i = 1; i < 30; i++) key('.')
    await settle()
    host.querySelector<HTMLElement>('[role="treeitem"][data-id="b"]')!.click()
    flushSync()

    const input = field('Transform', 'X')
    input.value = '2'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.describe()[0]!.position).toEqual([2, 0, 0])
    const track = doc.describeAnimation().tracks.find((t) => t.id === 'b')!
    expect(track.property).toBe('position')
    expect(track.keys.map((k) => [k.time, k.value])).toEqual([
      [0, [0, 0, 0]],
      [1, [2, 0, 0]],
    ])

    // one undo step takes back the move and its key
    key('z', { mod: true })
    await settle()
    expect(doc.describeAnimation().tracks).toEqual([])
    expect(doc.describe()[0]!.position).toEqual([0, 0, 0])

    // a gizmo drag with Auto key on is one undo step with its key
    const view = FakeView.last!
    view.options.onTransform(
      'b',
      { position: [0, 0, 3], rotation: [0, 0, 0], scale: [1, 1, 1] },
      true,
    )
    await settle()
    expect(
      doc
        .describeAnimation()
        .tracks.map((t) => t.property)
        .sort(),
    ).toEqual(['position', 'rotation', 'scale'])
    key('z', { mod: true })
    await settle()
    expect(doc.describeAnimation().tracks).toEqual([])

    // Auto key off: an edit sets no key
    $<HTMLButtonElement>('[data-testid="tl-autokey"]')!.click()
    input.value = '1'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.describeAnimation().tracks).toEqual([])
  })

  it('export video is offered once the scene is animated and opens its dialog', async () => {
    await open()
    const button = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === 'Export video',
      )!
    expect(button().disabled).toBe(true)
    expect(button().title).toBe('Nothing is animated yet: set keys in the timeline first')
    await doc.apply([{ op: 'key', id: 'b', property: 'position', time: 1, value: [1, 0, 0] }])
    await settle()
    expect(button().disabled).toBe(false)
    button().click()
    await vi.waitFor(() => {
      if (!host.querySelector('[role="dialog"]')) throw new Error('no dialog yet')
    }, 10_000)
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('Export video')
  })
})
