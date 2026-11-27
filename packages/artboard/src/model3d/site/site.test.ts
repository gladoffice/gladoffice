// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Live 3D on exported websites (docs/spec/scene3d-embed.md): the website folder's viewer
// markup, files and fallbacks, and the viewer's orbit.
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { createDocument } from '../../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../../export/gladoffice-file'
import { exportHtml } from '../../export/html/bundle'
import { buildPresentedExport } from '../../export/html/present'
import type { ArtboardDocument, Model3dElement } from '../../types'
import { createModel3d, posterKey } from '../camera'
import { createOrbit, drag, key, step, zoom, zoomLimits } from './orbit'

vi.mock('./asset', () => ({ viewerScript: async () => '/* the viewer */' }))

/** a GLB with one mesh, and the glTF extensions given */
function glb(extensions: string[] = []): Uint8Array {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    ...(extensions.length ? { extensionsUsed: extensions } : {}),
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [-1, -1, -1], max: [1, 1, 1], count: 8, type: 'VEC3', componentType: 5126 }],
  })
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
const PNG = 'data:image/png;base64,iVBORw0KGgo='

function model(over: Partial<Model3dElement> = {}, bytes = glb()): Model3dElement {
  const el = createModel3d({
    src: `data:model/gltf-binary;base64,${toBase64(bytes)}`,
    bounds: { center: [0, 0, 0], radius: Math.sqrt(3) },
    width: 400,
    height: 300,
    poster: PNG,
    name: 'Teapot',
  })
  el.posterOf = posterKey(el)
  return { ...el, ...over }
}

function site(...elements: Model3dElement[]): ArtboardDocument {
  const doc = createDocument({ width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.elements = elements
  return doc
}

async function folder(doc: ArtboardDocument) {
  const zip = unzipSync(
    new Uint8Array(await (await exportHtml(doc, 'site', { format: 'folder' })).arrayBuffer()),
  )
  const page = new DOMParser().parseFromString(strFromU8(zip['index.html']!), 'text/html')
  return { zip, page }
}

describe('the website folder', () => {
  it(
    "an interactive 3D model exports its GLB file, the viewer script and the viewer's markup over the poster",
    { timeout: 120_000 },
    async () => {
      const bytes = glb()
      const a = model(
        {
          interactive: true,
          autoRotate: true,
          matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1],
        },
        bytes,
      )
      // the same model twice is one file
      const b = { ...model({ interactive: true }, bytes), id: 'twin', name: '' }
      const { zip, page } = await folder(site(a, b))
      expect([...zip['assets/model-1.glb']!]).toEqual([...bytes])
      expect(zip['assets/model-2.glb']).toBeUndefined()
      expect(strFromU8(zip['js/model-viewer.js']!)).toBe('/* the viewer */')
      const scripts = [...page.querySelectorAll('script[src="js/model-viewer.js"]')]
      expect(scripts).toHaveLength(1)
      expect(scripts[0]!.getAttribute('type')).toBe('module')

      const box = page.querySelector<HTMLElement>(`[data-el-id="${a.id}"] .artboard-model3d`)!
      expect(box.getAttribute('data-model3d-src')).toBe('assets/model-1.glb')
      expect(JSON.parse(box.getAttribute('data-model3d-view')!)).toEqual({
        camera: a.camera,
        radius: a.bounds.radius,
        matrix: a.matrix,
        autoRotate: true,
      })
      expect(box.getAttribute('tabindex')).toBe('0')
      expect(box.getAttribute('role')).toBe('application')
      expect(box.getAttribute('aria-label')).toBe('Teapot')
      expect(box.getAttribute('aria-roledescription')).toBe('3D model')
      expect(box.style.position).toBe('relative')
      // the poster stays: the first paint and the fallback, sized by CSS
      const poster = box.querySelector('img')!
      expect(poster.getAttribute('src')).toMatch(/^assets\/\d+\.png$/)
      expect(zip[poster.getAttribute('src')!]).toBeDefined()
      // without a name, the label is "3D model"
      const twin = page.querySelector(`[data-el-id="twin"] .artboard-model3d`)!
      expect(twin.getAttribute('data-model3d-src')).toBe('assets/model-1.glb')
      expect(twin.getAttribute('aria-label')).toBe('3D model')
      // the GLB is a file, never a data URL in the page
      expect(strFromU8(zip['index.html']!)).not.toContain('data:model/gltf-binary')
    },
  )

  it(
    'a 3D model that is not interactive exports as its poster only',
    { timeout: 120_000 },
    async () => {
      const { zip, page } = await folder(site(model()))
      expect(Object.keys(zip).filter((f) => f.endsWith('.glb'))).toEqual([])
      expect(zip['js/model-viewer.js']).toBeUndefined()
      expect(page.querySelector('[data-model3d-src]')).toBeNull()
      expect(page.querySelector('.artboard-model3d img')).not.toBeNull()
    },
  )

  it(
    'a compressed model exports as its poster only and the README says so',
    { timeout: 120_000 },
    async () => {
      const draco = model(
        { interactive: true, name: 'Engine' },
        glb(['KHR_draco_mesh_compression']),
      )
      const { zip, page } = await folder(site(draco))
      expect(Object.keys(zip).filter((f) => f.endsWith('.glb'))).toEqual([])
      expect(zip['js/model-viewer.js']).toBeUndefined()
      expect(page.querySelector('[data-model3d-src]')).toBeNull()
      expect(page.querySelector('.artboard-model3d img')).not.toBeNull()
      const readme = strFromU8(zip['README.md']!)
      expect(readme).toContain('## 3D models')
      expect(readme).toContain('- Engine: poster only (Draco compression)')
    },
  )

  it(
    'the single HTML file and Present turn the model, its GLB in the page',
    { timeout: 120_000 },
    async () => {
      const doc = site(model({ interactive: true }))
      const glbUrl = /data-model3d-src="data:model\/gltf-binary;base64,[^"]+"/
      // the viewer reads a data URL in memory: a self-contained page fetches nothing
      const single = await (await exportHtml(doc, 'site', { format: 'single' })).text()
      expect(single).toMatch(glbUrl)
      expect(single).toContain('/* the viewer */')
      expect(single).not.toContain('js/model-viewer.js')
      const present = await buildPresentedExport(doc, 'site')
      const page = present.page(present.pages[0]!)!
      expect(page).toMatch(glbUrl)
      expect(page).toContain('/* the viewer */')
      expect(present.files?.size ?? 0).toBe(0)
    },
  )
})

describe('the viewer', () => {
  const camera = {
    azimuth: 0,
    elevation: 0,
    distance: 10,
    fov: 45,
    target: [0, 0, 0] as [number, number, number],
  }

  it('the orbit turns by drag, glides with damping, zooms within its limits and answers the keys', () => {
    const orbit = createOrbit(camera, 2)
    // dragging right turns the model to the right: the eye goes left
    drag(orbit, 100, 0, 360, 0.1)
    expect(orbit.camera.azimuth).toBeCloseTo(-50)
    expect(orbit.velocity[0]).toBeCloseTo(-500)
    drag(orbit, 0, 1000, 360, 0)
    expect(orbit.camera.elevation).toBe(89)
    // the glide slows down and stops
    const before = orbit.camera.azimuth
    expect(step(orbit, 1 / 60)).toBe(true)
    expect(orbit.camera.azimuth).toBeLessThan(before)
    for (let i = 0; i < 600 && step(orbit, 1 / 60); i++);
    expect(orbit.velocity).toEqual([0, 0])
    expect(step(orbit, 1 / 60)).toBe(false)
    // zoom limits: 0.35 × the start, not inside the model, × 3 out
    expect(zoomLimits(10, 2)).toEqual([3.5, 30])
    expect(zoomLimits(10, 5)).toEqual([5.5, 30])
    expect(zoomLimits(1, 5)).toEqual([1, 3])
    zoom(orbit, 0.01)
    expect(orbit.camera.distance).toBe(3.5)
    zoom(orbit, 100)
    expect(orbit.camera.distance).toBe(30)
    // keys: arrows turn by 10°, + and − zoom, Home goes back to the start
    expect(key(orbit, 'Home')).toBe(true)
    expect(orbit.camera).toEqual(camera)
    key(orbit, 'ArrowRight')
    key(orbit, 'ArrowUp')
    expect(orbit.camera).toMatchObject({ azimuth: 10, elevation: 10 })
    key(orbit, '+')
    expect(orbit.camera.distance).toBeLessThan(10)
    key(orbit, '-')
    expect(orbit.camera.distance).toBeCloseTo(10)
    expect(key(orbit, 'a')).toBe(false)
    // the start stays as it was
    expect(orbit.start).toEqual(camera)
  })

  it('reduced motion stops the glide and the auto-rotation', () => {
    const orbit = createOrbit(camera, 2)
    expect(step(orbit, 1, { autoRotate: true })).toBe(true)
    expect(orbit.camera.azimuth).toBeCloseTo(12)
    drag(orbit, 50, 0, 360, 0.05)
    const turned = orbit.camera.azimuth
    expect(step(orbit, 1 / 60, { autoRotate: true, reducedMotion: true })).toBe(false)
    expect(orbit.camera.azimuth).toBe(turned)
    expect(orbit.velocity).toEqual([0, 0])
  })
})

it('Interactive on the web and Turn by itself are saved in .glad; other values are dropped', async () => {
  const doc = site(model({ interactive: true, autoRotate: true }), {
    ...model(),
    id: 'other',
    interactive: 'yes' as never,
    autoRotate: 1 as never,
  })
  const opened = await parseGladOfficeFile(serializeDoc(doc))
  const [a, b] = opened.pages[0]!.elements as Model3dElement[]
  expect(a).toMatchObject({ interactive: true, autoRotate: true })
  expect(b!.interactive).toBeUndefined()
  expect(b!.autoRotate).toBeUndefined()
})
