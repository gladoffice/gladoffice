// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// 3D models in Design and Slides (docs/spec/scene3d-embed.md). WebGL is not in jsdom: the
// poster's drawing function and the live view are fakes.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { embedLiveContext } from '../embed/preview.svelte'
import type { Model3dElement } from '../types'
import {
  createModel3d,
  fitCamera,
  isPosterStale,
  MODEL3D_VIEWS,
  orbitEye,
  orbitOf,
  posterKey,
} from './camera'
import { glbBounds, glbBytes } from '@gladoffice/scene3d-core/embed'
import { clearPosterCache, renderPoster, type DrawPoster } from './poster'
import { refreshPoster } from './refresh'
import { model3dUi, startOrbit, stopOrbit } from './ui.svelte'
import Model3dBody from './Model3dBody.svelte'

const live = vi.hoisted(() => ({ cameras: [] as unknown[], disposed: 0 }))
// the poster's default drawing (./poster loads it on use); a body on the editing canvas
// draws a stale poster again, so without this fake three.js would load after the test
vi.mock('@gladoffice/scene3d-core/embed/draw', () => ({
  drawPoster: async () => new Uint8Array([0x89, 0x50]),
}))
vi.mock('./live', async () => ({
  clampCamera: (await import('./camera')).clampCamera,
  liveView: async () => ({
    setCamera: (c: unknown) => live.cameras.push(c),
    dispose: () => live.disposed++,
  }),
}))

/** a GLB whose JSON names one mesh: a 2 m cube moved 3 m along x and scaled 2 by its parent */
export function testGlb(): Uint8Array {
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { scale: [2, 2, 2], children: [1] },
      { translation: [3, 0, 0], mesh: 0 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [-1, -1, -1], max: [1, 1, 1], count: 8, type: 'VEC3', componentType: 5126 }],
  }
  let text = JSON.stringify(json)
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const out = new Uint8Array(20 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(body, 20)
  return out
}
const GLB_SRC = `data:model/gltf-binary;base64,${toBase64(testGlb())}`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

const model = (over: Partial<Model3dElement> = {}): Model3dElement => ({
  ...createModel3d({
    src: GLB_SRC,
    bounds: { center: [6, 0, 0], radius: Math.sqrt(12) },
    width: 400,
    height: 300,
  }),
  id: 'm',
  ...over,
})

function load(el: Model3dElement) {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
}
const current = () => editor.doc.pages[0]!.elements[0] as Model3dElement

const apps: ReturnType<typeof mount>[] = []
beforeEach(() => {
  clearPosterCache()
  live.cameras.length = 0
  live.disposed = 0
})
afterEach(() => {
  stopOrbit()
  flushSync()
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
})

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('3D models', () => {
  it('an orbit camera puts the eye on its sphere and frames the bounds from each view', () => {
    const bounds = { center: [1, 2, 3] as [number, number, number], radius: 2 }
    for (const [view, [azimuth, elevation]] of Object.entries(MODEL3D_VIEWS)) {
      const c = fitCamera(bounds, 4 / 3, view as keyof typeof MODEL3D_VIEWS)
      expect(c).toMatchObject({ azimuth, elevation, fov: 45, target: [1, 2, 3] })
      const eye = orbitEye(c)
      expect(Math.hypot(eye[0] - 1, eye[1] - 2, eye[2] - 3)).toBeCloseTo(c.distance, 6)
      // the sphere fits the narrower field of view (here the vertical one) with a tenth to spare
      expect(c.distance).toBeCloseTo((2 / Math.sin((22.5 * Math.PI) / 180)) * 1.1, 6)
      const back = orbitOf(eye, [1, 2, 3], 45)
      expect(back.azimuth).toBeCloseTo(azimuth, 6)
      expect(back.elevation).toBeCloseTo(elevation, 6)
    }
    // the front looks from +Z, the left from -X
    close(orbitEye(fitCamera(bounds, 1, 'front')), [1, 2, 3 + fitCamera(bounds, 1).distance])
    expect(orbitEye(fitCamera(bounds, 1, 'left'))[0]).toBeLessThan(1)
    // a tall frame: the horizontal field of view decides
    expect(fitCamera(bounds, 0.5).distance).toBeGreaterThan(fitCamera(bounds, 1).distance)
  })

  it("glbBounds reads the model's box through its node transforms", () => {
    // the cube spans x 4..8 (moved 3, then scaled 2), y and z -2..2
    const b = glbBounds(testGlb())
    close(b.center, [6, 0, 0])
    expect(b.radius).toBeCloseTo(Math.sqrt(12), 6)
    // through a matrix (PowerPoint's transform): moved 10 m along y
    const moved = glbBounds(testGlb(), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 10, 0, 1])
    close(moved.center, [6, 10, 0])
    expect(glbBounds(new Uint8Array(4))).toEqual({ center: [0, 0, 0], radius: 1 })
    expect(glbBytes(GLB_SRC)).toEqual(testGlb())
    expect(glbBytes('data:image/png;base64,AAAA')).toBeNull()
  })

  it('a new 3D model element is framed from three-quarter with a fresh poster key', () => {
    const el = createModel3d({
      src: GLB_SRC,
      bounds: glbBounds(testGlb()),
      width: 400,
      height: 300,
      poster: 'data:image/png;base64,AAAA',
    })
    expect(el).toMatchObject({ type: 'model3d', width: 400, height: 300, rotation: 0, opacity: 1 })
    expect(el.camera).toEqual(fitCamera(el.bounds, 4 / 3, 'threeQuarter'))
    expect(el.posterOf).toBe(posterKey(el))
    expect(isPosterStale(el)).toBe(false)
    expect(isPosterStale({ ...el, poster: undefined })).toBe(true)
  })

  it('a camera change or a resize makes the poster stale; a move does not', () => {
    const el = model({ poster: 'data:image/png;base64,AAAA' })
    el.posterOf = posterKey(el)
    expect(isPosterStale({ ...el, x: 50, y: 70 })).toBe(false)
    // the same aspect, larger: still the same view
    expect(isPosterStale({ ...el, width: 800, height: 600 })).toBe(false)
    expect(isPosterStale({ ...el, width: 500 })).toBe(true)
    expect(isPosterStale({ ...el, camera: { ...el.camera, azimuth: 10 } })).toBe(true)
  })

  it('the poster is drawn once per model and view with the injected drawing function', async () => {
    const draw = vi.fn<DrawPoster>(async () => PNG)
    const el = model()
    const first = await renderPoster(el, { draw })
    expect(first).toEqual({
      poster: `data:image/png;base64,${toBase64(PNG)}`,
      posterOf: posterKey(el),
    })
    expect(draw).toHaveBeenCalledTimes(1)
    expect(draw.mock.calls[0]![0]).toMatchObject({ camera: el.camera, width: 800, height: 600 })
    expect(draw.mock.calls[0]![0].glb).toEqual(testGlb())
    // the same model and view (another element, a move) draws nothing
    await renderPoster({ ...el, id: 'copy', x: 9 }, { draw })
    expect(draw).toHaveBeenCalledTimes(1)
    // another view draws again; a large frame is capped at 2048 pixels
    await renderPoster({ ...el, width: 4000, height: 1000 }, { draw })
    expect(draw).toHaveBeenCalledTimes(2)
    expect(draw.mock.calls[1]![0]).toMatchObject({ width: 2048, height: 512 })
  })

  it('a stale poster is replaced without an undo step', async () => {
    load(model())
    editor.updateElements(['m'], (e) => {
      if (e.type === 'model3d') e.camera = { ...e.camera, azimuth: 90 }
    })
    const before = editor.doc
    await refreshPoster(current(), async () => PNG)
    expect(current().poster).toBe(`data:image/png;base64,${toBase64(PNG)}`)
    expect(isPosterStale(current())).toBe(false)
    expect(editor.doc).not.toBe(before)
    // undo goes back past the camera change, not to the poster-less state of the same camera
    editor.undo()
    expect(current().camera.azimuth).toBe(40)
    expect(current().poster).toBeUndefined()
  })

  it('orbit mode changes the camera in one undo step', async () => {
    load(model())
    const host = document.body.appendChild(document.createElement('div'))
    apps.push(
      mount(Model3dBody, { target: host, props: { el: current() }, context: embedLiveContext() }),
    )
    startOrbit('m')
    flushSync()
    const surface = host.querySelector<HTMLElement>('[data-model3d-orbit]')!
    expect(surface).not.toBeNull()
    expect(host.querySelector('img')).toBeNull()
    await vi.waitFor(() => expect(live.cameras.length).toBeGreaterThan(0))
    surface.setPointerCapture = () => {}
    const at = (type: string, x: number, y: number) =>
      surface.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 }),
      )
    at('pointerdown', 0, 0)
    at('pointermove', 20, 10)
    at('pointermove', 40, 20)
    at('pointerup', 40, 20)
    surface.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))
    flushSync()
    // nothing in the document while turning
    expect(current().camera.azimuth).toBe(40)
    stopOrbit()
    flushSync()
    expect(live.disposed).toBe(1)
    expect(model3dUi.orbiting).toBeNull()
    expect(current().camera.azimuth).toBeCloseTo(20, 6)
    expect(current().camera.elevation).toBeCloseTo(34, 6)
    expect(current().camera.distance).toBeGreaterThan(model().camera.distance)
    editor.undo()
    expect(current().camera.azimuth).toBe(40)
  })

  it('a 3D model saves to .glad and opens with its model, camera, bounds and poster', () => {
    const el = model({ poster: 'data:image/png;base64,AAAA', matrix: [...Array(16).keys()] })
    el.posterOf = posterKey(el)
    el.pptx = { descr: 'A cube' }
    const doc = createDocument({ width: 1000, height: 800 })
    doc.pages[0]!.elements = [el]
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0]
    expect(back).toEqual(el)
  })

  it('the .glad reader refuses a 3D model whose src is not a GLB and cleans its other fields', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const bad = { ...model(), id: 'bad', src: 'https://example.com/model.glb' }
    const messy = {
      ...model(),
      id: 'messy',
      camera: { azimuth: 270, elevation: 120, distance: 5, fov: 500, target: [0, 0, 0] },
      bounds: { center: [0, 0], radius: -1 },
      poster: 'https://example.com/poster.png',
      posterOf: 'x',
      matrix: [1, 2, 3],
      pptx: [1],
    }
    doc.pages[0]!.elements = [bad, messy] as unknown as Model3dElement[]
    const json = JSON.parse(serializeDoc(doc)) as { pages: { elements: unknown[] }[] }
    // a whole file with an unreadable element does not open; the element alone is named
    expect(() => parseGladOfficeFile(JSON.stringify(json))).toThrow()
    json.pages[0]!.elements = [messy]
    const back = parseGladOfficeFile(JSON.stringify(json)).pages[0]!.elements[0] as Model3dElement
    expect(back.camera).toEqual({
      azimuth: -90,
      elevation: 89,
      distance: 5,
      fov: 120,
      target: [0, 0, 0],
    })
    expect(back.bounds).toEqual({ center: [0, 0, 0], radius: 1 })
    expect(back.poster).toBeUndefined()
    expect(back.posterOf).toBeUndefined()
    expect(back.matrix).toBeUndefined()
    expect(back.pptx).toBeUndefined()
  })

  it("a 3D clip's turn is saved in .glad, cut to ±360, and dropped when it is 0 or not a number", () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const read = (turn: unknown) => {
      doc.pages[0]!.elements = [{ ...model(), turn } as unknown as Model3dElement]
      return (parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0] as Model3dElement).turn
    }
    expect(read(-45)).toBe(-45)
    expect(read(1000)).toBe(360)
    expect(read(-720)).toBe(-360)
    expect(read(0)).toBeUndefined()
    expect(read('fast')).toBeUndefined()
  })

  it('Model3dBody shows the poster, and a stand-in without one', () => {
    const el = model({ poster: 'data:image/png;base64,AAAA' })
    el.posterOf = posterKey(el)
    const shown = document.body.appendChild(document.createElement('div'))
    apps.push(mount(Model3dBody, { target: shown, props: { el } }))
    const bare = document.body.appendChild(document.createElement('div'))
    apps.push(mount(Model3dBody, { target: bare, props: { el: model() } }))
    flushSync()
    expect(shown.querySelector('img')?.getAttribute('src')).toBe(el.poster)
    expect(bare.querySelector('img')).toBeNull()
    expect(bare.querySelector('[data-model3d-standin]')).not.toBeNull()
  })

  it('the model3d modules are imported only on use', () => {
    const root = join(__dirname, '..')
    // core's `./embed` and `./mat4` are plain numbers (docs/spec/docs-model3d.md, Shared code)
    const lazy =
      /^(three|@gladoffice\/(scene3d|scene3d-core(?!\/(embed|mat4)$)|model-library))(\/|$)|^model3d\/(draw|live|insert|linked)(\.ts)?$/
    // the website viewer is a file of its own, imported only as `?worker&url` (site/asset.ts)
    const allowed = new Set([
      'model3d/draw.ts',
      'model3d/live.ts',
      'model3d/insert.ts',
      'model3d/site/viewer.ts',
      // the viewer's clip lighting, bundled into that file only
      'model3d/site/clip-lights.ts',
      // the 3D object fly-through's own modules, imported with the fly-through kind (fly-through.md, 7)
      'fly-through/model/live.ts',
      'fly-through/model/pose.ts',
      // the 3D space's WebGL part and its orbit view, imported on use (fly-through.md, 9.4, 9.6)
      'fly-through/space/webgl.ts',
      'fly-through/space/scenery.ts',
      'fly-through/space/burst.ts',
      'components/fly-through/space/OrbitView.svelte',
      'components/fly-through/space/orbit.ts',
    ])
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name)) files.push(path)
      }
    }
    walk(root)
    const offenders: string[] = []
    for (const file of files) {
      const rel = relative(root, file).replaceAll('\\', '/')
      const text = readFileSync(file, 'utf8')
      // static imports only: `import(…)` is on use
      for (const m of text.matchAll(
        /^\s*import\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
      )) {
        const spec = m[1]!
        const target = /^(three|@gladoffice\/(scene3d|model-library))/.test(spec)
          ? spec
          : rel.startsWith('model3d/') && spec.startsWith('./')
            ? `model3d/${spec.slice(2)}`
            : spec.includes('/model3d/')
              ? `model3d/${spec.split('/model3d/')[1]}`
              : null
        if (target && lazy.test(target) && !allowed.has(rel))
          offenders.push(`${rel} imports ${spec}`)
      }
    }
    // the check sees the lazy modules' own imports
    expect(files.some((f) => f.endsWith(join('model3d', 'live.ts')))).toBe(true)
    expect(offenders).toEqual([])
  })
})
