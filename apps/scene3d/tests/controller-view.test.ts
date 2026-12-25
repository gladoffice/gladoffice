// SPDX-License-Identifier: Apache-2.0
// The editor's controller and viewport against the view (docs/spec/scene3d.md, The editor),
// with the in-memory document and view of fake-doc.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import type { EditorHandle } from '@gladoffice/platform'
import { FakeDoc, FakeView, node } from './fake-doc'

let nextDoc: FakeDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? new FakeDoc(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})

const { SceneController } = await import('../src/controller.svelte')
const { mountEditor } = await import('../src/index')
type SceneNode = import('../src/core').SceneNode

/** the fake view with what `SceneView` adds for the editor: its camera and the background */
class View extends FakeView {
  readonly orbit = { orbit: true }
  background: string | null | undefined
  currentCamera() {
    return this.orbit
  }
  setBackground(color: string | null) {
    this.background = color
  }
}

function controllerOf(tree: SceneNode[] = []) {
  const doc = new FakeDoc(tree)
  const controller = new SceneController(doc)
  const view = new View({ onTransform: controller.onTransform })
  controller.attachView(view)
  return { doc, controller, view }
}

const box = (id: string, extra: Partial<SceneNode> = {}) =>
  node(id, 'primitive', { shape: 'box', ...extra })

describe('the controller and the view', () => {
  it('Undo waits for a batch of the AI that is still being built', async () => {
    const { doc, controller } = controllerOf()
    await controller.addLight('directional')
    let built = () => {}
    doc.settled = () => new Promise((resolve) => (built = resolve))
    const undone = controller.undo()
    await tick()
    expect(doc.steps).toBe(1)
    built()
    await undone
    expect(doc.steps).toBe(0)
  })

  it('Render image draws the current view when the scene has no render camera', () => {
    const { doc, controller, view } = controllerOf([box('a'), node('cam', 'camera')])
    expect(controller.renderSource().camera).toBe(view.orbit)
    const cam = { camera: 'cam' }
    vi.spyOn(doc, 'node').mockReturnValue(cam as never)
    doc.state.settings.activeCamera = 'cam'
    controller.refresh()
    expect(controller.renderSource().camera).toBe(cam)
  })

  it('a drag keeps a step the AI made between two of its values', async () => {
    const { doc, controller } = controllerOf([box('a')])
    const drag = (x: number) => {
      controller.live('x', [{ op: 'transform', id: 'a', position: [x, 0, 0] }], 'Move')
      return controller.idle()
    }
    await drag(1)
    await drag(2)
    expect(doc.steps).toBe(1)
    await doc.apply([{ op: 'rename', id: 'a', name: 'AI' }])
    await drag(3)
    expect(controller.find('a')).toMatchObject({ name: 'AI', position: [3, 0, 0] })
    expect(doc.steps).toBe(3)
  })

  it("the scene's background shows in the view; none follows the theme", async () => {
    const { controller, view } = controllerOf()
    expect(view.background).toBe('#202020')
    await controller.setScene({ background: '#3366ff' })
    expect(view.background).toBe('#3366ff')
    await controller.setScene({ background: null })
    expect(view.background).toBeNull()
  })

  it('adding a light or a camera frames it', async () => {
    const { controller, view } = controllerOf()
    const light = await controller.addLight('directional')
    expect(controller.find(light)).toMatchObject({
      kind: 'light',
      light: { light: 'directional' },
      position: [2, 4, 3],
    })
    expect(controller.selection).toEqual([light])
    const point = await controller.addLight('point')
    expect(controller.find(point)).toMatchObject({ kind: 'light', light: { light: 'point' } })
    const camera = await controller.addCamera()
    expect(controller.find(camera)).toMatchObject({
      kind: 'camera',
      camera: { camera: 'perspective' },
      position: [0, 1.6, 5],
    })
    expect(controller.selection).toEqual([camera])
    expect(view.framed).toEqual([[light], [point], [camera]])
  })

  it('a gizmo drag moves, turns and scales every selected object by the same change, one undo step', async () => {
    const { doc, controller } = controllerOf([
      box('a', { position: [1, 0, 0], scale: [1, 1, 1] }),
      box('b', { position: [3, 0, 2], rotation: [0, 10, 0], scale: [2, 2, 2] }),
    ])
    controller.select(['a', 'b'])
    const steps = doc.steps
    controller.onTransform(
      'a',
      { position: [1.5, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      true,
    )
    await controller.idle()
    expect(doc.steps).toBe(steps + 1)
    expect(controller.find('a')!.position).toEqual([1.5, 0, 0])
    expect(controller.find('b')!.position).toEqual([3.5, 0, 2])
    controller.onTransform(
      'a',
      { position: [1.5, 0, 0], rotation: [0, 45, 0], scale: [1, 1, 1] },
      true,
    )
    await controller.idle()
    expect(controller.find('b')!.rotation).toEqual([0, 55, 0])
    controller.onTransform(
      'a',
      { position: [1.5, 0, 0], rotation: [0, 45, 0], scale: [2, 1, 1] },
      true,
    )
    await controller.idle()
    expect(controller.find('b')!.scale).toEqual([4, 2, 2])
    await controller.undo()
    expect(controller.find('a')!.scale).toEqual([1, 1, 1])
    expect(controller.find('b')!.scale).toEqual([2, 2, 2])
  })

  it('a gizmo drag of several objects is one batch of operations', async () => {
    const { doc, controller } = controllerOf([box('a'), box('b')])
    const apply = vi.spyOn(doc, 'apply')
    controller.select(['a', 'b'])
    controller.onTransform(
      'a',
      { position: [1, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      true,
    )
    await controller.idle()
    expect(apply).toHaveBeenCalledTimes(1)
    expect((apply.mock.calls[0]![0] as { id: string }[]).map((op) => op.id)).toEqual(['a', 'b'])
  })

  it('scale stays at 0.001 or more', async () => {
    const { controller } = controllerOf([box('a')])
    await controller.setTransform('a', 'scale', 0, 0)
    expect(controller.find('a')!.scale).toEqual([0.001, 1, 1])
    await controller.setTransform('a', 'scale', 1, -2)
    expect(controller.find('a')!.scale).toEqual([0.001, 0.001, 1])
    controller.select(['a'])
    controller.onTransform(
      'a',
      { position: [0, 0, 0], rotation: [0, 0, 0], scale: [-1, 0, 2] },
      true,
    )
    await controller.idle()
    expect(controller.find('a')!.scale).toEqual([0.001, 0.001, 2])
  })

  it('Add in edit mode leaves edit mode first', async () => {
    const { controller } = controllerOf([box('a')])
    const close = vi.fn()
    controller.editMode = { close, refresh() {} } as never
    const id = await controller.addPrimitive('cone')
    expect(close).toHaveBeenCalledOnce()
    expect(controller.editMode).toBeNull()
    expect(controller.selection).toEqual([id])
  })

  it('every file that cannot be added says so, each name once', async () => {
    const { doc, controller } = controllerOf()
    vi.spyOn(doc, 'addAsset').mockImplementation(async (_bytes, name) => {
      throw new Error(name === 'bad.glb' ? 'unreadable' : 'not a model or an image')
    })
    await controller.addModels([
      { name: 'bad.glb', bytes: new Uint8Array([1]) },
      { name: 'model.fbx', bytes: new Uint8Array([1]) },
    ])
    expect(controller.message).toContain('bad.glb could not be added: unreadable')
    expect(controller.message).toContain('model.fbx could not be added: not a model or an image')
    expect(controller.message.match(/model\.fbx/g)).toHaveLength(1)
  })

  it('a material image that cannot be read says so', async () => {
    const material = { map: 'existing-image', color: '#3366ff' }
    const { doc, controller } = controllerOf([box('a', { material })])
    vi.spyOn(doc, 'addAsset').mockRejectedValue(new Error('not a model or an image'))
    await controller.setPicture('a', { name: 'notes.txt', bytes: new Uint8Array([1]) })
    expect(controller.message).toBe('notes.txt could not be added: not a model or an image')
    expect(controller.find('a')?.material).toEqual(material)
    expect(doc.steps).toBe(0)
  })
})

describe('the viewport', () => {
  let handle: EditorHandle | undefined
  let host: HTMLElement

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
    nextDoc = undefined
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  async function open(tree: SceneNode[] = []) {
    host = document.body.appendChild(document.createElement('div'))
    nextDoc = new FakeDoc(tree)
    handle = await mountEditor(host, {
      lang: 'en',
      platform: {} as never,
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
      exportFile: vi.fn(async () => true),
    })
    flushSync()
  }
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )

  it('a lost WebGL context shows the no-WebGL note until it is back', async () => {
    await open()
    const canvas = FakeView.last!.canvas
    const note = () => host.querySelector('.s3-viewport [role="alert"]')
    expect(note()).toBeNull()
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    flushSync()
    expect(note()?.textContent).toBe('This browser cannot show 3D: WebGL is off or missing.')
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    flushSync()
    expect(note()).toBeNull()
  })

  it('a press on the viewport closes an open drawer', async () => {
    await open([box('a')])
    button('Properties')!.click()
    flushSync()
    const right = host.querySelector<HTMLElement>('.s3-right')!
    expect(right.hidden).toBe(false)
    FakeView.last!.canvas.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 5 }),
    )
    await tick()
    flushSync()
    expect(right.hidden).toBe(true)
  })
})
