// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Living Photo panel with its switch on (docs/spec/living-photo.md, 2, 4.1 and 4.2): its
// rows, the undo steps of its edits and the three entry points.
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { presetLayers, type LivingPhoto } from '@gladoffice/living-photo'
import { registerArtboardCapabilities } from '../../../host/capabilities'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument, createImage } from '../../../utils/factory'
import type { ImageElement } from '../../../types'
import { ui } from '../../uiState.svelte'
import { overlays } from '../../overlays.svelte'
import { openCanvasMenu } from '../../canvas/contextMenu'
import { closeEditor, openEditor, stubBrowser } from '../../test-editor'
import { openLivingPanel } from '../living-open'
import LivingOverlay from './LivingOverlay.svelte'
import LivingPanel from './LivingPanel.svelte'
import { session } from './session.svelte'
import { clearToast, lastToast } from '../../../../dev/src/toasts'
import { pick, rows } from '../../../../tests/select'

// the build's own constant too, which lazy-parts.ts tests before FEATURE_LIVING (architecture.md,
// Feature switches: workers fold at the import)
vi.hoisted(() => {
  ;(globalThis as { __GLADOFFICE_FEATURE_LIVING__?: string }).__GLADOFFICE_FEATURE_LIVING__ = 'on'
})
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))
// the photo and the analysis as a browser would give them: a 4 × 4 photo whose lower half
// the detector calls water
const detecting = vi.hoisted(() => ({ wait: null as Promise<void> | null }))
vi.mock('./pixels', () => ({
  photoPixels: async () => ({ w: 4, h: 4, data: new Uint8ClampedArray(64) }),
  runDetect: async () => (
    await detecting.wait,
    {
      horizon: 0.5,
      sun: [0.5, 0.25],
      masks: {
        water: new Uint8ClampedArray(16).fill(255, 8),
        sky: new Uint8ClampedArray(16).fill(255, 0, 8),
      },
      confidence: { horizon: 0.9, sun: 0.8, sky: 0.8, water: 0.8 },
      notes: [],
    }
  ),
}))
// packing draws on a canvas: each packing gives a new data URL here
let packed = 0
// the subject the cut-out finds: none here unless a test sets one, or a failure
const subject = vi.hoisted(() => ({
  mask: null as Uint8ClampedArray | null,
  fail: false,
  /** the model's download, when a test holds it */
  wait: null as Promise<void> | null,
  asked: 0,
}))
/** the data of the masks packed last */
let packedData: Uint8ClampedArray | undefined
vi.mock('@gladoffice/cutout/subject', () => ({
  findSubject: async (_: unknown, _progress: unknown, signal?: AbortSignal) => {
    subject.asked++
    await Promise.race([
      subject.wait,
      new Promise((_, stop) => signal?.addEventListener('abort', () => stop(signal.reason))),
    ])
    if (subject.fail) throw new Error('model missing')
    return subject.mask ?? new Uint8ClampedArray(16)
  },
}))
vi.mock('@gladoffice/living-photo/brush', async (load) => ({
  ...(await load<typeof import('@gladoffice/living-photo/brush')>()),
  packMasks: async (masks: { data: Uint8ClampedArray }) => {
    packedData = masks.data
    return `data:image/png;base64,${btoa(`masks ${++packed}`)}`
  },
  unpackMasks: async () => {
    const data = new Uint8ClampedArray(64)
    for (let i = 3; i < 64; i += 4) data[i] = 255
    return { w: 4, h: 4, data }
  },
}))

const PHOTO = 'data:image/png;base64,cGhvdG8='

function openDoc(picture: Partial<ImageElement> = {}) {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createImage({ id: 'p', src: PHOTO, naturalAspect: 4 / 3, ...picture })]
  editor.loadDoc(doc)
  editor.select(['p'])
}
const picture = () => editor.page.elements.find((e) => e.id === 'p') as ImageElement
const sea = (): LivingPhoto => ({ v: 1, seed: 7, layers: presetLayers('sea') })
const living = () => picture().living
const steps = () => picture().animation

async function settled() {
  for (let i = 0; i < 4; i++) {
    flushSync()
    await tick()
    await new Promise((r) => setTimeout(r, 0))
  }
  flushSync()
}

async function openPanel() {
  openLivingPanel('p')
  const view = render(LivingPanel)
  await settled()
  return view
}

afterEach(async () => {
  cleanup()
  await vi.waitFor(() => expect(session.busy).toBeNull())
  document.body.replaceChildren()
  editor.activePanel = null
  ui.living = null
  overlays.menu = null
})

describe('the Living Photo panel', () => {
  it("the panel shows the spec's rows for the picture", async () => {
    openDoc({ living: sea() })
    await openPanel()
    const panel = document.querySelector('[data-living-panel]')!
    expect(panel.querySelectorAll('[role="switch"]')).toHaveLength(2)
    expect(panel.querySelector('[data-living-detect]')).not.toBeNull()
    expect(panel.querySelector<HTMLButtonElement>('[data-living-preset]')!.value).toBe('sea')
    expect(
      [...panel.querySelectorAll('[data-living-layer]')].map((n) =>
        n.getAttribute('data-living-layer'),
      ),
    ).toEqual(['water', 'clouds', 'glow', 'rays', 'sparkle', 'fog', 'depth', 'push', 'grade'])
    // no sun yet: glow and rays wait for one
    expect(panel.querySelector('[data-living-layer="glow"] input')!.hasAttribute('disabled')).toBe(
      true,
    )
    expect(
      panel.querySelectorAll('[data-living-masks] [data-command="living.channel"]'),
    ).toHaveLength(4)
    expect(panel.querySelector('[data-living-masks] [role="group"]')!.ariaLabel).toBe('Masks')
    expect(panel.querySelector('[data-living-fill]')).not.toBeNull()
    expect(panel.querySelector('[data-living-freeze]')).not.toBeNull()
    expect(rows(panel.querySelector('[data-living-period]')!).map((o) => o.value)).toEqual([
      '8000',
      '10000',
      '15000',
      '20000',
      '30000',
    ])
    expect(panel.querySelector('[data-living-shuffle]')).not.toBeNull()
    expect(panel.querySelector('[data-living-export]')).not.toBeNull()
    expect(panel.querySelector('[data-living-remove]')).not.toBeNull()
  })

  it('a slider drag is one undo step', async () => {
    openDoc({ living: sea() })
    await openPanel()
    await fireEvent.click(document.querySelector('[data-living-disclose="water"]')!)
    const slider = document.querySelector<HTMLInputElement>('[data-command="living.water.amount"]')!
    const before = editor.past.length
    await fireEvent.pointerDown(slider)
    for (const v of ['0.7', '0.8', '0.9']) await fireEvent.input(slider, { target: { value: v } })
    await fireEvent.pointerUp(slider)
    await fireEvent.change(slider)
    expect(living()!.layers.find((l) => l.kind === 'water')).toMatchObject({ amount: 0.9 })
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(living()!.layers.find((l) => l.kind === 'water')).toMatchObject({ amount: 0.6 })
  })

  it('a preset sets the layers and changing a layer makes it Custom', async () => {
    openDoc({ living: sea() })
    await openPanel()
    const select = document.querySelector<HTMLButtonElement>('[data-living-preset]')!
    pick(select, 'lake')
    expect(living()!.layers).toEqual(presetLayers('lake'))
    await settled()
    expect(select.value).toBe('lake')
    await fireEvent.click(document.querySelector('[data-living-layer="clouds"] input')!)
    await settled()
    expect(living()!.layers.some((l) => l.kind === 'clouds')).toBe(false)
    expect(select.value).toBe('custom')
  })

  it('Remove Living Photo removes living and the step in one undo step', async () => {
    openDoc({
      living: sea(),
      animation: { effect: 'living-photo', trigger: 'loop', duration: 15000, delay: 0, order: 1 },
    })
    await openPanel()
    const before = editor.past.length
    await fireEvent.click(document.querySelector('[data-living-remove]')!)
    expect(living()).toBeUndefined()
    expect(steps()).toBeUndefined()
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(living()).toBeDefined()
    expect(steps()?.effect).toBe('living-photo')
  })

  it('a picture that loses its Living Photo while the panel is open gets no new Detect', async () => {
    openDoc()
    const step = { effect: 'living-photo', trigger: 'loop', duration: 15000, delay: 0, order: 1 }
    editor.updateElements(['p'], (el) => {
      if (el.type === 'image') el.living = sea()
      el.animation = step as ImageElement['animation']
    })
    await openPanel()
    editor.undo()
    flushSync()
    expect(living()).toBeUndefined()
    expect(session.busy).toBeNull()
  })

  it('closing the panel during Detect writes nothing', async () => {
    openDoc()
    let arrive = () => {}
    detecting.wait = new Promise((resolve) => (arrive = resolve))
    try {
      const view = await openPanel()
      expect(session.busy).toBe('detect')
      const before = editor.past.length
      await fireEvent.click(document.querySelector('[data-living-remove]')!)
      view.unmount()
      const after = editor.past.length
      arrive()
      await vi.waitFor(() => expect(session.busy).toBeNull())
      expect(living()).toBeUndefined()
      expect(steps()).toBeUndefined()
      expect(after - before).toBeLessThanOrEqual(1)
      expect(editor.past.length).toBe(after)
    } finally {
      arrive()
      detecting.wait = null
    }
  })

  it('opening on a picture without living runs Detect and applies Sea in one undo step', async () => {
    openDoc()
    const before = editor.past.length
    await openPanel()
    await vi.waitFor(() => expect(living()?.masks).toBeDefined())
    expect(living()).toMatchObject({
      v: 1,
      horizon: 0.5,
      sun: [0.5, 0.25],
      masks: expect.stringMatching(/^data:image\/png;base64,/),
      layers: presetLayers('sea'),
    })
    // the clock step comes with it, so the picture plays
    expect(steps()).toMatchObject({ effect: 'living-photo', trigger: 'loop', duration: 15000 })
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(living()).toBeUndefined()
  })

  it('a brush stroke and a fill click are one undo step each', async () => {
    openDoc({ living: sea() })
    await openPanel()
    const before = editor.past.length
    session.channel = 'freeze'
    session.size = 256
    session.stroke(1, 1)
    session.stroke(3, 3, [1, 1])
    // painting happens in memory; the document changes once, at the stroke's end
    expect(editor.past.length).toBe(before)
    await session.commit('p')
    expect(living()!.masks).toMatch(/^data:image\/png;base64,/)
    expect(editor.past.length).toBe(before + 1)
    session.channel = 'water'
    await session.fillAt(picture(), 1, 1, false)
    expect(editor.past.length).toBe(before + 2)
    expect(session.hasWater).toBe(true)
  })

  it('Depth has its strength and the near/far brush; a stroke is one undo step', async () => {
    openDoc({ living: sea() })
    await openPanel()
    const row = document.querySelector('[data-living-layer="depth"]')!
    await fireEvent.click(row.querySelector('input')!)
    expect(living()!.layers).toContainEqual({ kind: 'depth', amount: 0.4 })
    await fireEvent.click(row.querySelector('[data-living-disclose]')!)
    expect(row.querySelectorAll('[data-command="living.depth.amount"]')).toHaveLength(1)
    const near = row.querySelector('[data-value="near"]')!
    await fireEvent.click(near)
    expect(session.tool).toBe('brush')
    expect(near.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-living-masks] [aria-pressed="true"]')).toBeNull()
    const before = editor.past.length
    session.size = 2048
    session.stroke(2, 2)
    await session.commit('p')
    session.size = 48
    // a hint alone is worth keeping
    expect(living()!.masks).toMatch(/^data:image\/png;base64,/)
    expect(packedData![(1 * 4 + 1) * 4 + 3]).toBe(254)
    expect(editor.past.length).toBe(before + 1)
    await fireEvent.click(near)
    expect(session.tool).toBeNull()
    // Select in the image editor… goes to a mask again, not to a brush nobody sees
    expect(session.channel).toBe('water')
  })

  it('the near/far brush goes down when Depth is switched off, its row shut or the panel closed', async () => {
    openDoc({ living: { ...sea(), layers: [{ kind: 'depth', amount: 0.4 }] } })
    const view = await openPanel()
    const row = document.querySelector('[data-living-layer="depth"]')!
    const shown = () => row.querySelector('[data-value="near"]')
    const arm = async () => {
      if (!row.querySelector('input')!.checked) await fireEvent.click(row.querySelector('input')!)
      if (!shown()) await fireEvent.click(row.querySelector('[data-living-disclose]')!)
      await fireEvent.click(shown()!)
      expect([session.tool, session.channel]).toEqual(['brush', 'near'])
    }
    const down = () => expect([session.tool, session.channel]).toEqual([null, 'water'])
    await arm()
    await fireEvent.click(row.querySelector('[data-living-disclose]')!)
    down()
    // the last layer keeps the Living Photo: another one beside it
    editor.updateElements(['p'], (el) => {
      ;(el as ImageElement).living!.layers.push({ kind: 'push', amount: 0.4 })
    })
    await settled()
    await arm()
    await fireEvent.click(row.querySelector('input')!)
    down()
    await arm()
    view.unmount()
    flushSync()
    down()
  })

  it("the image editor's selection becomes the chosen mask, one undo step", async () => {
    openDoc({ living: sea() })
    await openPanel()
    const selection = Uint8Array.from({ length: 16 }, (_, p) => (p < 8 ? 255 : 0))
    const got = { blob: new Blob(['x']), width: 4, height: 4, selection, same: true }
    const openImageEditor = vi.fn(async (_: { src: string; selection?: boolean }) => got)
    registerArtboardCapabilities({ imageEditor: async () => ({ openImageEditor }) as never })
    const before = editor.past.length
    await fireEvent.click(document.querySelector('[data-living-select]')!)
    await vi.waitFor(() => expect(living()!.masks).toBeDefined())
    expect(openImageEditor.mock.calls[0]![0]).toMatchObject({ src: PHOTO, selection: true })
    expect([...packedData!].filter((_, i) => i % 4 === 0)).toEqual([...selection])
    expect(picture().src).toBe(PHOTO)
    expect(editor.past.length).toBe(before + 1)
  })

  it('a picture changed in the image editor is applied too, and Cancel changes nothing', async () => {
    openDoc({ living: sea() })
    await openPanel()
    const got = { blob: new Blob(['new']), width: 4, height: 4, selection: null, same: false }
    const openImageEditor = vi.fn(async (): Promise<typeof got | null> => null)
    registerArtboardCapabilities({ imageEditor: async () => ({ openImageEditor }) as never })
    const button = document.querySelector('[data-living-select]')!
    const before = editor.past.length
    await fireEvent.click(button)
    await vi.waitFor(() => expect(session.busy).toBeNull())
    expect(editor.past.length).toBe(before)
    openImageEditor.mockResolvedValueOnce(got)
    await settled()
    await fireEvent.click(button)
    await vi.waitFor(() => expect(picture().src).not.toBe(PHOTO))
    expect(living()!.masks).toBeUndefined()
    expect(editor.past.length).toBe(before + 1)
  })

  it('Freeze subject freezes the subject next to water or sky, and says when it finds none or fails', async () => {
    openDoc({ living: sea() })
    await openPanel()
    const button = document.querySelector<HTMLButtonElement>('[data-living-freeze]')!
    // nothing found: nothing changes, and a message says so
    subject.mask = null
    const before = editor.past.length
    await fireEvent.click(button)
    await vi.waitFor(() =>
      expect(lastToast()?.text).toBe('No subject was found next to the water or the sky.'),
    )
    expect(editor.past.length).toBe(before)
    // a failure is a message, never silence
    clearToast()
    subject.fail = true
    await vi.waitFor(() => expect(button.disabled).toBe(false))
    await fireEvent.click(button)
    await vi.waitFor(() => expect(lastToast()?.text).toBe('Freeze subject could not run.'))
    subject.fail = false
    // a subject in the lower half (the default water): frozen, one undo step
    clearToast()
    subject.mask = new Uint8ClampedArray(16).fill(255, 8)
    await vi.waitFor(() => expect(button.disabled).toBe(false))
    await fireEvent.click(button)
    await vi.waitFor(() => expect(editor.past.length).toBe(before + 1))
    expect(lastToast()).toBeNull()
    expect(session.masks!.data[(3 * 4 + 1) * 4 + 2]).toBe(255)
  })

  it('Freeze subject keeps to its picture when another one is chosen during the download', async () => {
    openDoc({ living: sea() })
    editor.addElements([
      createImage({
        id: 'q',
        src: PHOTO,
        living: { ...sea(), masks: 'data:image/png;base64,cQ==' },
      }),
    ])
    let arrive = () => {}
    subject.wait = new Promise((resolve) => (arrive = resolve))
    subject.mask = new Uint8ClampedArray(16).fill(255)
    const other = () => editor.page.elements.find((e) => e.id === 'q') as ImageElement
    const asked = subject.asked
    try {
      const frozen = session.freezeSubject(picture())
      await vi.waitFor(() => expect(subject.asked).toBe(asked + 1))
      await session.load(other())
      arrive()
      expect(await frozen).toBe(true)
      // the first picture's own masks, with the subject frozen
      expect(packedData!.some((v, i) => i % 4 === 2 && v > 0)).toBe(true)
      expect(living()!.masks).toBeDefined()
      expect(other().living!.masks).toBe('data:image/png;base64,cQ==')
      expect(session.masks!.data.some((v, i) => i % 4 === 2 && v > 0)).toBe(false)
    } finally {
      subject.wait = subject.mask = null
    }
  })

  it('Freeze subject writes nothing when an undo changed the masks during the download', async () => {
    openDoc({ living: sea() })
    await openPanel()
    session.channel = 'water'
    await session.fillAt(picture(), 1, 1, false)
    expect(living()!.masks).toBeDefined()
    let arrive = () => {}
    subject.wait = new Promise((resolve) => (arrive = resolve))
    subject.mask = new Uint8ClampedArray(16).fill(255)
    const asked = subject.asked
    try {
      const frozen = session.freezeSubject(picture())
      await vi.waitFor(() => expect(subject.asked).toBe(asked + 1))
      editor.undo()
      await settled()
      const before = editor.past.length
      arrive()
      await frozen
      expect(living()!.masks).toBeUndefined()
      expect(editor.past.length).toBe(before)
    } finally {
      subject.wait = subject.mask = null
    }
  })

  it('Freeze subject writes nothing when an undo took the Living Photo away meanwhile', async () => {
    openDoc()
    editor.updateElements(['p'], (el) => {
      if (el.type === 'image') el.living = sea()
    })
    let arrive = () => {}
    subject.wait = new Promise((resolve) => (arrive = resolve))
    subject.mask = new Uint8ClampedArray(16).fill(255)
    const asked = subject.asked
    try {
      const frozen = session.freezeSubject(picture())
      await vi.waitFor(() => expect(subject.asked).toBe(asked + 1))
      editor.undo()
      const before = editor.past.length
      arrive()
      await frozen
      expect(living()).toBeUndefined()
      expect(editor.past.length).toBe(before)
      await vi.waitFor(() =>
        expect(session.masks!.data.some((v, i) => i % 4 === 2 && v > 0)).toBe(false),
      )
    } finally {
      subject.wait = subject.mask = null
    }
  })

  it('a stroke after the first Detect was undone is kept, on masks of its own', async () => {
    openDoc()
    await openPanel()
    await vi.waitFor(() => expect(living()?.masks).toBeDefined())
    editor.undo()
    await settled()
    expect(session.hasWater).toBe(false)
    session.channel = 'water'
    await session.fillAt(picture(), 1, 1, false)
    expect(living()?.masks).toBeDefined()
  })

  it('closing the panel stops Freeze subject without a message', async () => {
    openDoc({ living: sea() })
    const view = await openPanel()
    clearToast()
    subject.wait = new Promise(() => {})
    const asked = subject.asked
    try {
      await fireEvent.click(document.querySelector('[data-living-freeze]')!)
      await vi.waitFor(() => expect(subject.asked).toBe(asked + 1))
      view.unmount()
      await vi.waitFor(() => expect(session.busy).toBeNull())
      expect(lastToast()).toBeNull()
      expect(living()!.masks).toBeUndefined()
    } finally {
      subject.wait = null
    }
  })

  it('a second fresh picture selected during Detect gets its own Detect', async () => {
    openDoc()
    editor.addElements([createImage({ id: 'q', src: PHOTO })])
    editor.select(['p'])
    let arrive = () => {}
    detecting.wait = new Promise((resolve) => (arrive = resolve))
    try {
      await openPanel()
      editor.select(['q'])
      await settled()
      arrive()
      const other = () => editor.page.elements.find((e) => e.id === 'q') as ImageElement
      await vi.waitFor(() => expect(other().living?.masks).toBeDefined())
      expect(living()?.masks).toBeDefined()
    } finally {
      detecting.wait = null
    }
  })

  it('the loop length and the seed are the step and the seed', async () => {
    openDoc({ living: sea() })
    await openPanel()
    pick(document.querySelector('[data-living-period]')!, '8000')
    expect(steps()).toMatchObject({ effect: 'living-photo', duration: 8000 })
    const seed = living()!.seed
    await fireEvent.click(document.querySelector('[data-living-shuffle]')!)
    expect(living()!.seed).not.toBe(seed)
  })
})

describe('the panel and the canvas tools', () => {
  /** the panel and the canvas overlay, the overlay's frame laid out at the picture's size */
  async function openTools(more: Partial<ImageElement> = {}) {
    openDoc({ width: 400, height: 300, ...more })
    await openPanel()
    render(LivingOverlay)
    await settled()
    const frame = document.querySelector<HTMLElement>('[data-living-overlay]')!
    const { zoom } = editor
    frame.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400 * zoom, height: 300 * zoom }) as DOMRect
    /** a point at photo coordinates (u, v) */
    const at = (u: number, v: number) => ({ clientX: 400 * zoom * u, clientY: 300 * zoom * v })
    return { frame, at }
  }

  it("on a phone the picture stays above the sheet when the panel's rows make it taller", async () => {
    let resized = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    const parent = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get')
    parent.mockReturnValue(document.body)
    document.body.getBoundingClientRect = () => ({ top: 0, width: 390 }) as DOMRect
    const sheet = document.body.appendChild(document.createElement('div'))
    sheet.className = 'artboard-sheet'
    let top = 454
    sheet.getBoundingClientRect = () => ({ top }) as DOMRect
    try {
      openDoc({ x: 0, y: 200, width: 300, height: 200 })
      editor.setViewport(1, { x: 0, y: 0 })
      ui.living = 'p'
      render(LivingOverlay)
      await settled()
      resized()
      expect(editor.pan).toEqual({ x: 0, y: 0 })
      top = 341
      resized()
      expect(editor.pan.y + 400 * editor.zoom).toBeLessThanOrEqual(341)
    } finally {
      vi.unstubAllGlobals()
      parent.mockRestore()
      delete (document.body as Partial<HTMLElement>).getBoundingClientRect
    }
  })

  it('Detect finds the horizon, the sun and the masks again and keeps the layers', async () => {
    openDoc({ living: { ...sea(), layers: presetLayers('lake'), horizon: 0.2, sun: [0.1, 0.1] } })
    await openPanel()
    const before = editor.past.length
    await fireEvent.click(document.querySelector('[data-living-detect]')!)
    await vi.waitFor(() => expect(living()!.horizon).toBe(0.5))
    expect(living()).toMatchObject({
      sun: [0.5, 0.25],
      masks: expect.stringMatching(/^data:image\/png;base64,/),
      layers: presetLayers('lake'),
    })
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(living()!.horizon).toBe(0.2)
  })

  it('Fill fills the water where the picture is clicked, one undo step', async () => {
    const { frame, at } = await openTools({ living: sea() })
    await vi.waitFor(() => expect(session.masks).not.toBeNull())
    session.channel = 'water'
    await fireEvent.click(document.querySelector('[data-living-fill]')!)
    expect(session.tool).toBe('fill')
    expect(document.querySelector('[data-living-fill]')!.getAttribute('aria-pressed')).toBe('true')
    const before = editor.past.length
    await fireEvent.pointerDown(frame, { button: 0, ...at(0.5, 0.8) })
    await vi.waitFor(() => expect(editor.past.length).toBe(before + 1))
    expect(session.hasWater).toBe(true)
    expect(living()!.masks).toMatch(/^data:image\/png;base64,/)
    // Fill again: back to the brush
    await fireEvent.click(document.querySelector('[data-living-fill]')!)
    expect(session.tool).toBe('brush')
    // Escape puts the tool down
    await fireEvent.keyDown(window, { key: 'Escape' })
    expect(session.tool).toBeNull()
  })

  it('Place sun puts the sun where the picture is clicked; the handles drag the sun and the horizon', async () => {
    const { frame, at } = await openTools({ living: { ...sea(), horizon: 0.5 } })
    await fireEvent.click(document.querySelector('[data-living-place-sun="row"]')!, { detail: 1 })
    expect(session.tool).toBe('sun')
    await fireEvent.pointerDown(frame, { button: 0, ...at(0.25, 0.25) })
    flushSync()
    expect(living()!.sun![0]).toBeCloseTo(0.25, 1)
    expect(living()!.sun![1]).toBeCloseTo(0.25, 1)
    expect(session.tool).toBeNull()

    // the sun handle drags the sun, the horizon line the horizon: one undo step each
    const drag = async (handle: Element, to: { clientX: number; clientY: number }) => {
      await fireEvent.pointerDown(handle, { button: 0, clientX: 0, clientY: 0 })
      window.dispatchEvent(new PointerEvent('pointermove', { ...to, bubbles: true }))
      window.dispatchEvent(new PointerEvent('pointerup', { ...to, bubbles: true }))
      flushSync()
    }
    const before = editor.past.length
    await drag(document.querySelector('[data-living-sun]')!, at(0.75, 0.3))
    expect(living()!.sun![0]).toBeCloseTo(0.75, 1)
    expect(living()!.sun![1]).toBeCloseTo(0.3, 1)
    await drag(document.querySelector('[data-living-horizon]')!, at(0.5, 0.6))
    expect(living()!.horizon).toBeCloseTo(0.6, 1)
    expect(editor.past.length).toBe(before + 2)
    editor.undo()
    expect(living()!.horizon).toBe(0.5)
  })

  it('the keyboard places the sun, and the arrows move it and the horizon', async () => {
    await openTools({ living: { ...sea(), horizon: 0.5 } })
    const keydown = async (target: Element, key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      await settled()
    }
    // the click of a key or of a screen reader: no pointer, no detail
    await fireEvent.click(document.querySelector('[data-living-place-sun="row"]')!)
    await settled()
    expect([living()!.sun, session.tool]).toEqual([[0.5, 0.5], null])
    const sun = document.querySelector<HTMLElement>('[data-living-sun]')!
    expect([document.activeElement, sun.tabIndex]).toEqual([sun, 0])
    await keydown(sun, 'ArrowUp')
    await keydown(sun, 'ArrowRight')
    expect(living()!.sun![0]).toBeCloseTo(0.51, 9)
    expect(living()!.sun![1]).toBeCloseTo(0.49, 9)
    expect(sun.getAttribute('aria-valuetext')).toBe('51%, 49%')
    // Tab is the browser's here: the canvas selects the next element with it
    const canvas = vi.fn()
    window.addEventListener('keydown', canvas)
    await keydown(sun, 'Tab')
    window.removeEventListener('keydown', canvas)
    expect(canvas).not.toHaveBeenCalled()
    const horizon = document.querySelector<HTMLElement>('[data-living-horizon]')!
    expect(horizon.tabIndex).toBe(0)
    await keydown(horizon, 'ArrowDown')
    expect(living()!.horizon).toBeCloseTo(0.51, 9)
    editor.undo()
    expect(living()!.horizon).toBe(0.5)
  })

  it('the horizon moved to the edge of a cropped, flipped picture stays there, and is heard as seen', async () => {
    await openTools({
      living: { ...sea(), horizon: 0.5 },
      naturalAspect: 1,
      cropScale: 3,
      flipV: true,
    })
    const horizon = document.querySelector<HTMLElement>('[data-living-horizon]')!
    horizon.focus()
    for (let i = 0; i < 6; i++) {
      const init = { key: 'ArrowUp', shiftKey: true, bubbles: true, cancelable: true }
      horizon.dispatchEvent(new KeyboardEvent('keydown', init))
      await settled()
    }
    expect(document.activeElement).toBe(horizon)
    expect(horizon.getAttribute('aria-valuenow')).toBe('0')
  })
})

describe('the entry points', () => {
  beforeAll(stubBrowser)
  afterEach(() => closeEditor())

  it('the three entry points open the panel on the picture', async () => {
    const photo = () => createImage({ id: 'p', src: PHOTO, naturalAspect: 4 / 3 })
    await openEditor([photo()])
    editor.select(['p'])
    await settled()
    // the picture's toolbar: Living Photo beside Remove background
    const button = document.querySelector<HTMLButtonElement>('[data-command="image.living"]')!
    expect(button.previousElementSibling?.hasAttribute('data-remove-background-open')).toBe(true)
    await fireEvent.click(button)
    expect(editor.activePanel).toBe('living')
    expect(ui.living).toBe('p')
    await settled()
    await vi.dynamicImportSettled()
    await settled()
    expect(document.querySelector('[data-living-panel]')).not.toBeNull()

    // the picture's context menu: Living Photo… right below Edit image
    editor.activePanel = null
    ui.living = null
    openCanvasMenu(10, 10, 'p')
    const items = (overlays.menu?.items ?? []).flatMap((i) =>
      typeof i === 'object' && 'onClick' in i ? [i] : [],
    )
    const labels = items.map((i) => i.label)
    expect(labels.indexOf('Living Photo…')).toBe(labels.indexOf('Edit image') + 1)
    items.find((i) => i.label === 'Living Photo…')!.onClick()
    expect(editor.activePanel).toBe('living')
    expect(ui.living).toBe('p')

    // the Animate panel's Living Photo row adds the clock step and opens the panel
    await openEditor([photo()])
    editor.select(['p'])
    editor.activePanel = 'animate'
    await settled()
    await vi.dynamicImportSettled()
    await settled()
    const loop = [...document.querySelectorAll<HTMLButtonElement>('[data-trigger] button')].find(
      (b) => b.textContent?.trim() === 'Loop',
    )!
    await fireEvent.click(loop)
    await settled()
    await fireEvent.click(document.querySelector('[data-pick-effect="living-photo"]')!)
    expect(steps()).toMatchObject({ effect: 'living-photo', trigger: 'loop' })
    expect(editor.activePanel).toBe('living')
    expect(ui.living).toBe('p')
  })
})
