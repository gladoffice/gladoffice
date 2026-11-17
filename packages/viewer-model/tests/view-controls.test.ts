// SPDX-License-Identifier: Apache-2.0
// The 3D model viewer's buttons and the view's mouse and keys (docs/spec/viewers.md, 3D
// model), on the real view with a stand-in for the WebGL renderer that records each frame.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Material, Mesh, Object3D, Vector3 } from 'three'

const frames = vi.hoisted(() => [] as { wireframe: boolean[] }[])
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    domElement = document.createElement('canvas')
    shadowMap = { enabled: false, type: 0 }
    setPixelRatio() {}
    setSize() {}
    render(scene: Object3D) {
      const wireframe: boolean[] = []
      scene.traverse((o) => {
        if ((o as Mesh).isMesh)
          wireframe.push((o as Mesh<never, Material & { wireframe: boolean }>).material.wireframe)
      })
      frames.push({ wireframe })
    }
    dispose() {}
    forceContextLoss() {}
  }
  return { ...three, WebGLRenderer: FakeRenderer }
})

const { BoxGeometry, Mesh: MeshClass, MeshStandardMaterial } = await import('three')
const { SceneView } = await import('@gladoffice/scene3d-core/view')
const { default: ModelActions } = await import('../src/ModelActions.svelte')
const { en } = await import('../src/i18n')

type Internals = {
  camera: { position: Vector3 }
  controls: { target: Vector3; update(): void }
  grid: { visible: boolean } | null
  axes: { visible: boolean }
}

beforeEach(() => {
  frames.length = 0
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

function setup() {
  const view = new SceneView()
  const material = new MeshStandardMaterial()
  view.root.add(new MeshClass(new BoxGeometry(2, 2, 2), material))
  const host = document.body.appendChild(document.createElement('div'))
  view.attach(host)
  view.resetView()
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(ModelActions, {
    target,
    props: { ui: { strings: en, lang: 'en' } as never, view, with3d: false },
  })
  flushSync()
  const inside = view as unknown as Internals
  const click = (name: string) => {
    target.querySelector<HTMLButtonElement>(`[data-mv-${name}]`)!.click()
    flushSync()
  }
  const pressed = (name: string) =>
    target.querySelector(`[data-mv-${name}]`)!.getAttribute('aria-pressed')
  const distance = () => inside.camera.position.distanceTo(inside.controls.target)
  return {
    view,
    material,
    inside,
    click,
    pressed,
    distance,
    done: () => {
      void unmount(app)
      view.dispose()
    },
  }
}

test('Reset view brings the camera back to the framed view', () => {
  const { inside, click, done } = setup()
  const framed = inside.camera.position.clone()
  const aim = inside.controls.target.clone()
  inside.camera.position.set(40, -3, 9)
  inside.controls.target.set(5, 5, 5)
  inside.controls.update()
  expect(inside.camera.position.distanceTo(framed)).toBeGreaterThan(1)
  click('reset')
  expect(inside.camera.position.distanceTo(framed)).toBeLessThan(1e-9)
  expect(inside.controls.target.distanceTo(aim)).toBeLessThan(1e-9)
  done()
})

test('Wireframe draws the materials as lines while it is on, and leaves the file solid', () => {
  const { material, click, pressed, done } = setup()
  expect(frames.at(-1)!.wireframe).toEqual([false])
  click('wireframe')
  expect(pressed('wireframe')).toBe('true')
  expect(frames.at(-1)!.wireframe).toEqual([true])
  // only the frame shows it: the model's own material stays solid for Save As
  expect(material.wireframe).toBe(false)
  click('wireframe')
  expect(pressed('wireframe')).toBe('false')
  expect(frames.at(-1)!.wireframe).toEqual([false])
  done()
})

test('Grid and Axes show and hide their helpers', () => {
  const { inside, click, pressed, done } = setup()
  expect(inside.grid!.visible).toBe(true)
  expect(pressed('grid')).toBe('true')
  click('grid')
  expect(inside.grid!.visible).toBe(false)
  expect(pressed('grid')).toBe('false')
  click('grid')
  expect(inside.grid!.visible).toBe(true)
  expect(inside.axes.visible).toBe(false)
  click('axes')
  expect(inside.axes.visible).toBe(true)
  expect(pressed('axes')).toBe('true')
  click('axes')
  expect(inside.axes.visible).toBe(false)
  done()
})

test('+ and - zoom the camera in and out about its target', () => {
  const { view, distance, done } = setup()
  const start = distance()
  const key = (k: string) => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
    view.canvas.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(key('+')).toBe(true)
  expect(distance()).toBeCloseTo(start * 0.9, 9)
  key('-')
  expect(distance()).toBeCloseTo(start * 0.9 * 1.1, 9)
  key('=')
  expect(distance()).toBeCloseTo(start * 0.9 * 1.1 * 0.9, 9)
  done()
})

test('the arrow keys pan the view: the target moves, the camera keeps its offset', () => {
  const { view, inside, done } = setup()
  // the pan is measured in the canvas's pixels: jsdom lays nothing out
  Object.defineProperty(view.canvas, 'clientWidth', { value: 600 })
  Object.defineProperty(view.canvas, 'clientHeight', { value: 400 })
  const target = inside.controls.target.clone()
  const offset = inside.camera.position.clone().sub(inside.controls.target)
  view.canvas.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true }),
  )
  expect(inside.controls.target.distanceTo(target)).toBeGreaterThan(1e-6)
  const after = inside.camera.position.clone().sub(inside.controls.target)
  expect(after.distanceTo(offset)).toBeLessThan(1e-6)
  done()
})

test('the wheel zooms: down moves the camera away, up brings it closer', () => {
  const { view, distance, done } = setup()
  const start = distance()
  view.canvas.dispatchEvent(
    new WheelEvent('wheel', { deltaY: 100, cancelable: true, bubbles: true }),
  )
  const out = distance()
  expect(out).toBeGreaterThan(start)
  view.canvas.dispatchEvent(
    new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true }),
  )
  view.canvas.dispatchEvent(
    new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true }),
  )
  expect(distance()).toBeLessThan(start)
  done()
})
