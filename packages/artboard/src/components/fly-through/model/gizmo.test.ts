// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D object in Page mode and its side panel (docs/spec/fly-through.md, 4.2 and 4.4).
// WebGL is not in jsdom: the live view and the poster drawing are fakes.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../../types'
import type { ModelPose, ModelFlyThrough } from '../../../types-fly-through'
import { createDocument, createPage, createText } from '../../../utils/factory'
import { defaultPose } from '../../../fly-through/model/motion'
import { model3dHost } from '../../../model3d/host'
import { dragPose } from './gizmo'
import PageObject from './PageObject.svelte'
import Panel from './Panel.svelte'

vi.mock('../../../fly-through/model/live', () => ({
  flyThroughLive: async () => ({ draw: () => {}, dispose: () => {} }),
}))
vi.mock('@gladoffice/scene3d-core/embed/draw', () => ({
  drawPoster: async () => new Uint8Array([0x89, 0x50]),
}))
/** core's model reader: a file's bytes become its data URL; one named bad.glb fails */
vi.mock('../../../model3d/insert', () => ({
  readModelFile: async (file: File) => {
    if (file.name === 'bad.glb') throw new Error('unreadable')
    return {
      src: `data:model/gltf-binary;base64,${btoa(await file.text())}`,
      bounds: { center: [0, 1, 0], radius: 2 },
    }
  },
}))

const flyThrough = (): ModelFlyThrough => ({
  kind: 'model',
  src: 'data:model/gltf-binary;base64,Z2xURgIAAAA=',
  bounds: { center: [0, 0, 0], radius: 1 },
  name: 'Car',
})

function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1600, height: 900 })
  doc.kind = 'deck'
  doc.pages = [createPage(), createPage()]
  doc.flyThrough = flyThrough()
  return doc
}
const poseOf = (i: number) =>
  (editor.doc.flyThrough as ModelFlyThrough).stops?.[editor.doc.pages[i]!.id]?.pose

const pointer = (target: EventTarget, type: string, x: number, y: number) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }),
  )

let app: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  document.body.replaceChildren()
})

describe('the 3D object gizmo', () => {
  it('drags move, size and turn the pose', () => {
    const pose: ModelPose = { x: 100, y: 100, size: 100, rx: 0, ry: 0, rz: 0 }
    expect(dragPose('move', pose, { x: 0, y: 0 }, { x: 10, y: -5 })).toMatchObject({
      x: 110,
      y: 95,
    })
    expect(dragPose('size', pose, { x: 0, y: 0 }, { x: 100, y: 160 }).size).toBeCloseTo(120)
    expect(dragPose('turn-y', pose, { x: 0, y: 0 }, { x: 60, y: 0 }).ry).toBe(30)
    expect(dragPose('turn-x', pose, { x: 0, y: 0 }, { x: 0, y: -60 }).rx).toBe(-30)
    // a quarter turn clockwise on screen about the centre
    expect(dragPose('turn-z', pose, { x: 150, y: 100 }, { x: 100, y: 150 }).rz).toBeCloseTo(-90)
    expect(dragPose('turn-y', { ...pose, ry: 170 }, { x: 0, y: 0 }, { x: 40, y: 0 }).ry).toBe(-170)
  })

  it('the 3D object is posed per slide with the gizmo in Page mode', async () => {
    editor.loadDoc(deck())
    const text = createText({ text: 'Title', x: 0, y: 0, width: 100, height: 40 })
    editor.mapDocument((d) => void d.pages[1]!.elements.push(text), { noHistory: true })
    editor.setPageIndex(1)
    editor.setViewport(1, { x: 0, y: 0 })
    const viewport = document.body.appendChild(document.createElement('div'))
    viewport.className = 'artboard-viewport'
    const page = viewport.appendChild(document.createElement('div'))
    page.dataset.elId = text.id
    app = mount(PageObject, { target: viewport })
    flushSync()
    const centre = defaultPose(editor.doc)
    // a press on an element over the object keeps the element's
    pointer(page, 'pointerdown', centre.x, centre.y)
    expect(viewport.querySelector('[data-fly-through-gizmo]')).toBeNull()
    // a press on the object's sphere selects it, on any slide; dragging moves it
    editor.select([text.id])
    pointer(viewport, 'pointerdown', centre.x, centre.y)
    flushSync()
    expect(editor.selection).toEqual([])
    expect(viewport.querySelector('[data-fly-through-gizmo]')).not.toBeNull()
    pointer(window, 'pointermove', centre.x + 40, centre.y + 10)
    pointer(window, 'pointerup', centre.x + 40, centre.y + 10)
    flushSync()
    // this slide's pose, one undo step; the first slide keeps the default
    expect(poseOf(1)).toMatchObject({ x: centre.x + 40, y: centre.y + 10, size: centre.size })
    expect(poseOf(0)).toBeUndefined()
    editor.undo()
    expect(poseOf(1)).toBeUndefined()
    // a press beside the sphere clears the selection, as Escape does
    editor.redo()
    pointer(viewport, 'pointerdown', centre.x + 40, centre.y + 10)
    flushSync()
    expect(viewport.querySelector('[data-fly-through-gizmo]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(viewport.querySelector('[data-fly-through-gizmo]')).toBeNull()
  })

  it('From the model library and From a file replace the model, one undo step each', async () => {
    editor.loadDoc(deck())
    const [, b] = editor.doc.pages.map((p) => p.id)
    model3dHost.pickLibraryModel = async () => ({
      name: 'Tree.glb',
      bytes: new TextEncoder().encode('tree'),
    })
    const panel = render(Panel, { props: { target: {}, stop: b } })
    const model = () => editor.doc.flyThrough as ModelFlyThrough
    const before = editor.past.length
    panel.container.querySelector<HTMLButtonElement>('[data-fly-through-model-library]')!.click()
    await vi.waitFor(() => expect(model().name).toBe('Tree'))
    expect(model().src).toBe(`data:model/gltf-binary;base64,${btoa('tree')}`)
    expect(model().bounds).toEqual({ center: [0, 1, 0], radius: 2 })
    expect(editor.past.length).toBe(before + 1)

    const input = panel.container.querySelector<HTMLInputElement>('.file-input')!
    const choose = async (file: File) => {
      Object.defineProperty(input, 'files', { configurable: true, value: [file] })
      await fireEvent.change(input)
    }
    await choose(new File(['boat'], 'Boat.glb'))
    await vi.waitFor(() => expect(model().name).toBe('Boat'))
    expect(editor.past.length).toBe(before + 2)
    // a file core cannot read changes nothing
    await choose(new File(['x'], 'bad.glb'))
    await vi.waitFor(() =>
      expect(
        panel.container
          .querySelector<HTMLButtonElement>('[data-fly-through-model-file]')!
          .hasAttribute('disabled'),
      ).toBe(false),
    )
    expect(model().name).toBe('Boat')
    expect(editor.past.length).toBe(before + 2)
    editor.undo()
    expect(model().name).toBe('Tree')
    delete model3dHost.pickLibraryModel
    panel.unmount()
  })

  it('the panel sets the pose, Same as previous and the move arriving at the stop', async () => {
    editor.loadDoc(deck())
    const [a, b] = editor.doc.pages.map((p) => p.id)
    const panel = render(Panel, { props: { target: {}, stop: b } })
    expect(panel.getByText('Car')).toBeTruthy()
    const size = panel.container.querySelector<HTMLInputElement>(
      '[data-command="fly-through.model.pose.size"]',
    )!
    await fireEvent.input(size, { target: { value: '300' } })
    await fireEvent.blur(size)
    expect(poseOf(1)).toMatchObject({ size: 300 })
    expect(poseOf(0)).toBeUndefined()
    panel.container
      .querySelector<HTMLButtonElement>('[data-command="fly-through.model.motion.burst"]')!
      .click()
    flushSync()
    expect((editor.doc.flyThrough as ModelFlyThrough).stops![b!]!.motion).toBe('burst')
    panel.container.querySelector<HTMLButtonElement>('[data-fly-through-model-same]')!.click()
    flushSync()
    expect(poseOf(1)).toBeUndefined()
    // the first stop has no arriving move and no Same as previous
    panel.unmount()
    const first = render(Panel, { props: { target: {}, stop: a } })
    expect(first.container.querySelector('[data-fly-through-model-motion]')).toBeNull()
    expect(first.container.querySelector('[data-fly-through-model-same]')).toBeNull()
  })
})
