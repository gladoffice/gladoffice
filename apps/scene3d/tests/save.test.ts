// SPDX-License-Identifier: Apache-2.0
// Saving and opening through the real `SceneDoc` (docs/spec/scene3d.md, The editor); only
// the WebGL view is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Scene, type Mesh, type Object3D } from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { saveModel, triangles } from '@gladoffice/scene3d-core/io'
import { glbWith } from '../../../packages/scene3d-core/tests/io-node-helpers'
import { FakeView } from './fake-doc'

/** the document the last mount made */
const made = vi.hoisted(() => ({ doc: undefined as { root: unknown } | undefined }))
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => (made.doc = real.createDoc()),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})

const { mountEditor } = await import('../src/index')

const handles: EditorHandle[] = []
async function open(file?: OfficeFile, callbacks: Partial<EditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const context: EditorContext = {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...callbacks,
  }
  const handle = await mountEditor(host, context)
  handles.push(handle)
  flushSync()
  return { host, handle }
}
const tree = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((row) => [
    row.dataset.id,
    row.getAttribute('aria-level'),
    row.textContent?.trim(),
  ])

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
  vi.unstubAllGlobals()
  for (const handle of handles.splice(0)) handle.dispose()
  document.body.replaceChildren()
})

describe('saving', () => {
  it('a newer minor scene asks the shell for Save As', async () => {
    const scene = new Scene()
    scene.userData.gladoffice = { format: 'glad-scene3d', schema: 1, minor: 2 }
    const file = {
      id: 'future',
      name: 'future.glb',
      bytes: await saveModel(scene, 'glb'),
      mimeType: 'model/gltf-binary',
      lastModified: 1,
    }
    const onSaveAsFirst = vi.fn()
    const onImportReport = vi.fn()
    await open(file, { onSaveAsFirst, onImportReport })
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    expect(onImportReport).toHaveBeenCalledWith({
      compat: [],
      items: [],
      newer: { schema: 1, minor: 2 },
    })
  })

  it('a newer major scene opens read-only and asks the shell for the newer-file notice', async () => {
    const scene = new Scene()
    scene.userData.gladoffice = { format: 'glad-scene3d', schema: 2 }
    const file = {
      id: 'future-major',
      name: 'future.glb',
      bytes: await saveModel(scene, 'glb'),
      mimeType: 'model/gltf-binary',
      lastModified: 1,
    }
    const onSaveAsFirst = vi.fn()
    const onNewerFormat = vi.fn()
    await open(file, { onSaveAsFirst, onNewerFormat })
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    expect(onNewerFormat).toHaveBeenCalledWith({
      format: 'glad-scene3d',
      fileSchema: 2,
      appSchema: 1,
    })
  })

  it('a file with parts a save leaves out asks the shell for Save As and names them', async () => {
    const open3d = async (extension: object, linked?: boolean) => {
      const bytes = glbWith((g) => {
        g.nodes = [{ mesh: 0, name: 'tile', extensions: { ACME_part: extension } }, {}]
        g.scenes = [{ nodes: [0] }, { nodes: [1] }]
        g.accessors.push(
          { bufferView: 0, byteOffset: 8, componentType: 5126, count: 2, type: 'SCALAR' },
          { bufferView: 0, componentType: 5126, count: 2, type: 'VEC3' },
        )
        const node = 'ids' in extension ? 1 : 0
        g.animations = [
          {
            channels: [{ sampler: 0, target: { node, path: 'translation' } }],
            samplers: [{ input: 2, output: 3 }],
          },
        ]
      })
      const file = {
        id: 'tile',
        name: 'tile.glb',
        bytes,
        mimeType: 'model/gltf-binary',
        lastModified: 1,
      }
      const onSaveAsFirst = vi.fn()
      const { host } = await open(file, { onSaveAsFirst, linked })
      return { onSaveAsFirst, said: host.querySelector('[role="alert"]')?.textContent ?? '' }
    }
    const lossy = await open3d({ ids: [1] })
    expect(lossy.onSaveAsFirst).toHaveBeenCalledOnce()
    expect(lossy.said).toContain(
      'tile.glb has parts that saving here leaves out: ACME_part and the animations of its other scenes.',
    )
    // a design's model goes back into the design: asking where would drop its link
    const linked = await open3d({ ids: [1] }, true)
    expect(linked.onSaveAsFirst).not.toHaveBeenCalled()
    expect(linked.said).toContain('ACME_part and the animations of its other scenes.')
    expect(linked.said).not.toContain('asks where')
    // what a save writes back asks nothing
    const kept = await open3d({ mode: 'calm' })
    expect(kept.onSaveAsFirst).not.toHaveBeenCalled()
    expect(kept.said).toBe('')
  })

  it('a new scene saves as GLB and opens again with the same tree', async () => {
    const { host, handle } = await open()
    const click = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)!
        .click()
    for (const entry of ['Cube', 'Sunlight', 'Camera']) {
      click('Add')
      flushSync()
      click(entry)
      await vi.waitFor(() => expect(tree(host).some((row) => row[2] === entry)).toBe(true))
    }
    const file = await handle.save()
    expect(file.name).toBe('Untitled.glb')
    expect(new TextDecoder().decode(file.bytes.subarray(0, 4))).toBe('glTF')
    const again = await open(file)
    expect(tree(again.host)).toEqual(tree(host))
  })
})

describe('a save an undo overtakes', () => {
  it('an undo after a write completes back to the opened scene writes the scene, not the written file', async () => {
    const scene = new Scene()
    scene.userData.gladoffice = { format: 'glad-scene3d', schema: 1 }
    const bytes = await saveModel(scene, 'glb')
    const file = { id: 's', name: 's.glb', bytes, mimeType: 'model/gltf-binary', lastModified: 1 }
    for (const during of [false, true]) {
      const onEdit = vi.fn<(rev: number) => void>()
      const { host, handle } = await open(file, { onEdit })
      host.querySelector<HTMLButtonElement>('button[aria-label="Add"]')!.click()
      flushSync()
      ;[...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((b) => b.textContent?.trim() === 'Cube')!
        .click()
      await vi.waitFor(() => expect(tree(host)).toHaveLength(1))
      const written = await handle.save()
      if (during) await handle.undo!()
      handle.saved!(written, written.rev)
      if (!during) await handle.undo!()
      // the undo is a revision of its own, so the shell keeps the tab unsaved
      expect(onEdit.mock.lastCall![0]).toBeGreaterThan(written.rev!)
      const next = await handle.save()
      expect(tree((await open(next)).host)).toEqual([])
    }
  })
})

describe('Save As a model format', () => {
  it('Save As OBJ or STL writes a copy and the tab keeps its GLB scene', async () => {
    const { host, handle } = await open()
    const click = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)!
        .click()
    click('Add')
    flushSync()
    click('Cube')
    await vi.waitFor(() => expect(tree(host).some((row) => row[2] === 'Cube')).toBe(true))
    // both are exports: the shell writes them and the tab stays on its scene
    expect(
      handle.saveFormats!()
        .filter((f) => f.export)
        .map((f) => f.id),
    ).toEqual(['obj', 'stl'])
    for (const id of ['obj', 'stl']) {
      const copy = await handle.save({ format: id })
      expect(copy.name).toBe(`Untitled.${id}`)
    }
    // the next Save is the scene again, as GLB
    const file = await handle.save()
    expect(file.name).toBe('Untitled.glb')
    expect(new TextDecoder().decode(file.bytes.subarray(0, 4))).toBe('glTF')
  })

  it('OBJ and STL of a scene of shapes, a light and a camera read back with every triangle of the shapes', async () => {
    const { host, handle } = await open()
    const click = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name)!
        .click()
    for (const entry of ['Cube', 'Sphere', 'Sunlight', 'Spotlight', 'Camera']) {
      click('Add')
      flushSync()
      click(entry)
      await vi.waitFor(() => expect(tree(host).some((row) => row[2] === entry)).toBe(true))
    }
    // the shapes' own triangles: lights and cameras have none, and none are written
    const scene = made.doc!.root as Object3D
    const shapes = triangles(scene)
    expect(shapes).toBeGreaterThan(12)
    // Save As and File › Export write the same copy
    expect(handle.exportFormats!().map((f) => f.id)).toEqual(['obj', 'stl'])
    for (const id of ['stl', 'obj']) {
      const saved = await handle.save({ format: id })
      const exported = await handle.exportAs!(id)
      expect(exported.name).toBe(`Untitled.${id}`)
      expect(exported.mimeType).toBe(`model/${id}`)
      expect(exported.bytes).toEqual(saved.bytes)
    }
    const stl = (await handle.exportAs!('stl')).bytes
    // binary STL: an 80-byte header, the triangle count, 50 bytes per triangle
    expect(new DataView(stl.buffer, stl.byteOffset).getUint32(80, true)).toBe(shapes)
    expect(stl.byteLength).toBe(84 + 50 * shapes)
    const geometry = new STLLoader().parse(stl.slice().buffer)
    expect(geometry.getAttribute('position').count / 3).toBe(shapes)
    // the cube's corners are in the STL, where the cube stands (its bottom on the ground)
    geometry.computeBoundingBox()
    expect(geometry.boundingBox!.min.y).toBeCloseTo(0, 5)
    const obj = new TextDecoder().decode((await handle.exportAs!('obj')).bytes)
    const read = new OBJLoader().parse(obj)
    const meshes: Mesh[] = []
    read.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh)
    })
    expect(meshes.map((m) => m.name)).toEqual(['Cube', 'Sphere'])
    expect(triangles(read)).toBe(shapes)
    await expect(handle.exportAs!('fbx')).rejects.toThrow(/No export fbx/)
    // the tab keeps its scene
    expect(tree(host).map((row) => row[2])).toEqual([
      'Cube',
      'Sphere',
      'Sunlight',
      'Spotlight',
      'Camera',
    ])
  })
})
