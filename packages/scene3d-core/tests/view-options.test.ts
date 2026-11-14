// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The view's editor options (docs/spec/scene3d.md, The view) with a stand-in for the WebGL
// renderer: snapping, the selection colour, Rendered shading and the orbit's arrow keys.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { DirectionalLight, Mesh, Object3D } from 'three'

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    domElement = document.createElement('canvas')
    shadowMap = { enabled: false, type: 0 }
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  return { ...three, WebGLRenderer: FakeRenderer }
})

const { SceneDoc } = await import('../src/doc/index')
const { SceneView } = await import('../src/view/index')
const { PCFShadowMap } = await import('three')

type Internals = {
  renderer: { shadowMap: { enabled: boolean; type: number } }
  controls: { _domElementKeyEvents: unknown }
  gizmoTool: {
    controls: { translationSnap: number | null; rotationSnap: number | null }
  } | null
  rig: Object3D[]
  boxes: Map<string, { material: { color: { getHexString(): string } } }>
}
const inside = (view: object) => view as unknown as Internals

async function scene() {
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'a', node: { kind: 'primitive', shape: 'box' } }])
  return doc
}
const meshes = (root: Object3D) => {
  const list: Mesh[] = []
  root.traverse((o) => {
    if ((o as Mesh).isMesh) list.push(o as Mesh)
  })
  return list
}

beforeEach(() => {
  // a frame draws at once (0: no frame left pending)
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
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('the view in the editor', () => {
  test('snapping set before the gizmo loads applies when it loads', async () => {
    const doc = await scene()
    const view = new SceneView(doc.root, { ground: true })
    view.snap(0.1, 15)
    view.select(['a'])
    await view.gizmo('move')
    const controls = inside(view).gizmoTool!.controls
    expect(controls.translationSnap).toBe(0.1)
    expect(controls.rotationSnap).toBeCloseTo(Math.PI / 12)
    view.snap(null, null)
    expect(controls.translationSnap).toBeNull()
    view.dispose()
  })

  test('the selection outline takes the colour of the accent token it is given', async () => {
    const doc = await scene()
    const view = new SceneView(doc.root, { ground: true, accent: '--kind-scene3d-accent' })
    const real = window.getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = real(element)
      const color = (element as HTMLElement).style?.color ?? ''
      return {
        ...style,
        color: color.startsWith('var(--kind-scene3d-accent') ? 'rgb(179, 74, 0)' : style.color,
      } as CSSStyleDeclaration
    })
    view.attach(document.body.appendChild(document.createElement('div')))
    view.select(['a'])
    expect(inside(view).boxes.get('a')!.material.color.getHexString()).toBe('b34a00')
    view.dispose()
  })

  test('Rendered shading turns on shadow maps, shadows on meshes and the key light', async () => {
    const doc = await scene()
    const view = new SceneView(doc.root, { ground: true })
    const { renderer, rig } = inside(view)
    const key = rig.find(
      (light) => (light as DirectionalLight).isDirectionalLight,
    ) as DirectionalLight
    view.setShading('rendered')
    view.render()
    expect(renderer.shadowMap).toEqual({ enabled: true, type: PCFShadowMap })
    expect(key.castShadow).toBe(true)
    expect(meshes(doc.root).every((m) => m.castShadow && m.receiveShadow)).toBe(true)
    view.setShading('wireframe')
    view.render()
    expect(renderer.shadowMap.enabled).toBe(false)
    expect(key.castShadow).toBe(false)
    expect(meshes(doc.root).some((m) => m.castShadow || m.receiveShadow)).toBe(false)
    // wireframe only while the view draws: the document's materials stay solid
    const material = meshes(doc.root)[0]!.material as unknown as { wireframe: boolean }
    const drawn: boolean[] = []
    vi.spyOn(renderer as unknown as { render(): void }, 'render').mockImplementation(() =>
      drawn.push(material.wireframe),
    )
    view.render()
    expect(drawn).toEqual([true])
    expect(material.wireframe).toBe(false)
    view.setShading('solid')
    expect(drawn.slice(1).length).toBeGreaterThan(0)
    expect(drawn.slice(1).every((wire) => !wire)).toBe(true)
    view.dispose()
  })

  test('a scene saved while the view shows wireframe is written solid', async () => {
    const doc = await scene()
    const view = new SceneView(doc.root, { ground: true })
    view.setShading('wireframe')
    const bytes = await doc.save()
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
      meshes: { primitives: { mode?: number }[] }[]
    }
    const modes = json.meshes.flatMap((m) => m.primitives.map((p) => p.mode ?? 4))
    expect(modes.length).toBeGreaterThan(0)
    // 4: triangles (1 would be lines)
    expect(modes.every((mode) => mode === 4)).toBe(true)
    view.dispose()
  })

  test("the orbit's arrow keys can be switched off; the viewer keeps them", async () => {
    const doc = await scene()
    const editor = new SceneView(doc.root, { ground: true, keys: false })
    expect(inside(editor).controls._domElementKeyEvents).toBeNull()
    const viewer = new SceneView(doc.root)
    expect(inside(viewer).controls._domElementKeyEvents).toBe(viewer.canvas)
    editor.dispose()
    viewer.dispose()
  })
})
