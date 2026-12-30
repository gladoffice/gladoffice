// SPDX-License-Identifier: Apache-2.0
// The 3D editor (docs/spec/scene3d.md, The editor) with the in-memory document and view of
// fake-doc.ts in place of core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { saveWhenUnsaved } from '../../../tools/testing/save-when-unsaved.mjs'
import { DEFAULTS, FakeDoc, FakeView, node, TABLE } from './fake-doc'

let nextDoc: FakeDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? new FakeDoc(),
    openDoc: (bytes: Uint8Array, name: string) => FakeDoc.open(bytes, name),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
    primitiveDefaults: (shape: string) => DEFAULTS[shape] ?? {},
    galleryList: async () => [{ id: 'table', nameKey: 'recipeTable' }],
    loadGalleryRecipe: async () => TABLE,
  }
})

const { mountEditor } = await import('../src/index')

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: FakeDoc

async function open(tree: SceneNode[] = [], file?: OfficeFile, extra: Partial<EditorContext> = {}) {
  host = document.body.appendChild(document.createElement('div'))
  doc = new FakeDoc(tree)
  nextDoc = doc
  const ctx = { ...context(file), ...extra }
  handle = await mountEditor(host, ctx)
  flushSync()
  return ctx
}
type SceneNode = import('../src/core').SceneNode

/** every queued edit has run and the page shows it */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve()
    await tick()
  }
  flushSync()
}

const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )
const menuItem = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === name,
  )
const row = (id: string) => host.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`)!
const field = (section: string, label: string) => {
  const box = [...host.querySelectorAll('section')].find(
    (s) => s.querySelector('h3')?.textContent === section,
  )!
  const scrub = [...box.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!
  return document.getElementById(scrub.htmlFor) as HTMLInputElement
}
function change(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
function key(key: string, options: { mod?: boolean; shift?: boolean } = {}) {
  host.querySelector('.s3-editor')!.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      shiftKey: options.shift ?? false,
      ctrlKey: Boolean(options.mod && !IS_MAC),
      metaKey: Boolean(options.mod && IS_MAC),
    }),
  )
}
function drag(type: string, target: HTMLElement, clientY = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, {
    clientY,
    dataTransfer: {
      setData() {},
      types: ['text/plain'],
      effectAllowed: 'move',
      dropEffect: 'move',
    },
  })
  target.dispatchEvent(event)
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
  nextDoc = undefined
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('3D editor', () => {
  it('a new scene is Untitled.glb with the File row and an empty outliner', async () => {
    const ctx = await open()
    expect(ctx.onTitle).toHaveBeenCalledWith('Untitled.glb')
    expect(host.querySelector('.gladoffice-file-row .gladoffice-file-menu-trigger')).not.toBeNull()
    expect(host.querySelector('.s3-viewport canvas')).toBe(FakeView.last!.canvas)
    expect(FakeView.last!.lights).toBe('rig')
    expect(host.textContent).toContain('The scene is empty')
    const file = await handle!.save()
    expect(file.name).toBe('Untitled.glb')
    expect(file.mimeType).toBe('model/gltf-binary')
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual(['glb', 'obj', 'stl'])
  })

  it('a file that is not GLB opens as a new scene that saves as GLB', async () => {
    const bytes = new TextEncoder().encode('v 0 0 0')
    const ctx = await open([], {
      id: 'f',
      name: 'chair.obj',
      bytes,
      mimeType: 'model/obj',
      lastModified: 1,
    })
    expect(ctx.onTitle).toHaveBeenCalledWith('chair.glb')
    expect(ctx.onDirty).toHaveBeenCalledWith(true)
    expect(row('m1').textContent).toContain('chair')
    const file = await handle!.save()
    expect(file.name).toBe('chair.glb')
    handle!.saved!(file, file.rev)
    // the written file is what the next Save hands back
    expect((await handle!.save()).bytes).toBe(file.bytes)
  })

  it('a .gltf opens as a new scene that saves as GLB beside it', async () => {
    const ctx = await open([], {
      id: 'f',
      name: 'chair.gltf',
      bytes: new TextEncoder().encode('{}'),
      mimeType: 'model/gltf+json',
      lastModified: 1,
    })
    expect(ctx.onTitle).toHaveBeenCalledWith('chair.glb')
    expect(ctx.onDirty).toHaveBeenCalledWith(true)
    expect((await handle!.save()).name).toBe('chair.glb')
  })

  it('adding a cube from the toolbar selects it and is one undo step', async () => {
    const ctx = await open()
    button('Add')!.click()
    flushSync()
    menuItem('Cube')!.click()
    await settle()
    expect(doc.steps).toBe(1)
    const [cube] = doc.describe()
    expect(cube).toMatchObject({ kind: 'primitive', shape: 'box', name: 'Cube' })
    expect(row(cube!.id).getAttribute('aria-selected')).toBe('true')
    expect(FakeView.last!.selected).toEqual([cube!.id])
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect(await handle!.undo!()).toBe(true)
    await settle()
    expect(doc.describe()).toEqual([])
    expect(host.querySelector('[role="treeitem"]')).toBeNull()
  })

  const addCube = async () => {
    button('Add')!.click()
    flushSync()
    menuItem('Cube')!.click()
    await settle()
  }
  const cubes = (bytes: Uint8Array) =>
    (JSON.parse(new TextDecoder().decode(bytes)) as { tree: unknown[] }).tree.length

  it('an edit made while a save writes is in the next save, after that save completes', async () => {
    // every change is a revision the shell hears, and saved() marks the step the written
    // capture holds (docs/spec/shell.md, Save state)
    await open()
    await addCube()
    const writing = await handle!.save()
    await addCube()
    handle!.saved!(writing, writing.rev)
    const next = await handle!.save()
    expect(cubes(writing.bytes)).toBe(1)
    expect(cubes(next.bytes)).toBe(2)
    expect(next.rev).toBe(2)
  })

  it('a redo to a step saved earlier is unsaved when a later save wrote another step', async () => {
    await open()
    await addCube()
    const first = await handle!.save()
    handle!.saved!(first, first.rev)
    await addCube()
    const second = await handle!.save()
    handle!.saved!(second, second.rev)
    await handle!.undo!()
    await settle()
    // one cube, as the first file held: written again, not the second file handed back
    const again = await handle!.save()
    expect(again.bytes).not.toBe(second.bytes)
    expect(cubes(again.bytes)).toBe(1)
  })

  it('a capture reads the committed document before it awaits', async () => {
    await open()
    await addCube()
    const capturing = handle!.save()
    // a cube asked for while the capture runs waits for it
    button('Add')!.click()
    flushSync()
    menuItem('Cube')!.click()
    const capture = await capturing
    expect(cubes(capture.bytes)).toBe(1)
    expect(capture.rev).toBe(1)
    await settle()
    expect(doc.describe()).toHaveLength(2)
  })

  it('adding an object frames it as Frame selection does, and undo leaves the view', async () => {
    // owner decision 2026-11-12: a small object (the 8 cm mug) is not left tiny
    await open()
    const view = FakeView.last!
    for (const [label, kind] of [
      ['Cube', 'primitive'],
      ['Sunlight', 'light'],
      ['Camera', 'camera'],
      ['Table', 'recipe'],
    ] as const) {
      button('Add')!.click()
      flushSync()
      menuItem(label)!.click()
      await vi.waitFor(() => expect(doc.describe().at(-1)?.kind).toBe(kind))
      await settle()
      expect(view.framed.at(-1)).toEqual([doc.describe().at(-1)!.id])
    }
    const viewport = host.querySelector<HTMLElement>('.s3-viewport')!
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(event, {
      dataTransfer: { types: ['Files'], files: [new File([new Uint8Array([1])], 'mug.glb')] },
    })
    viewport.dispatchEvent(event)
    await vi.waitFor(() => expect(doc.describe().at(-1)?.kind).toBe('model'))
    await settle()
    expect(view.framed.at(-1)).toEqual([doc.describe().at(-1)!.id])
    const framings = view.framed.length
    expect(await handle!.undo!()).toBe(true)
    await settle()
    expect(view.framed).toHaveLength(framings)
  })

  it('Save is on for a document the shell counts as unsaved, as one restored after a reload', async () => {
    const bytes = new Uint8Array(await new FakeDoc().save())
    const file = { id: 'a', name: 'a.glb', bytes, mimeType: 'model/gltf-binary', lastModified: 1 }
    await open([], file, { unsaved: true })
    const edit = () => {
      button('Add')!.click()
      flushSync()
      menuItem('Cube')!.click()
    }
    await saveWhenUnsaved({ host, handle: handle!, edit })
  })

  it('a new object that would stand inside another goes beside it, one undo step', async () => {
    await open()
    const add = async (label: string) => {
      button('Add')!.click()
      flushSync()
      menuItem(label)!.click()
      await settle()
    }
    await add('Cube')
    FakeView.last!.nextBeside = 1.1
    await add('Sphere')
    await settle()
    expect(doc.describe().map((n) => n.position)).toEqual([
      [0, 0, 0],
      [1.1, 0, 0],
    ])
    await handle!.undo!()
    await settle()
    expect(doc.describe()).toHaveLength(1)
    // a light keeps its own place
    await add('Sunlight')
    expect(doc.describe()[1]!.position).toEqual([2, 4, 3])
  })

  it('a light makes the view use the scene lights instead of the rig', async () => {
    await open()
    button('Add')!.click()
    flushSync()
    menuItem('Sunlight')!.click()
    await settle()
    expect(doc.describe()[0]!.light?.light).toBe('directional')
    expect(FakeView.last!.lights).toBe('scene')
  })

  it('the outliner lists the scene and renames, hides, reorders and reparents through operations', async () => {
    await open([
      node('a', 'primitive', { name: 'Box A', shape: 'box' }),
      node('b', 'primitive', { name: 'Box B', shape: 'box' }),
      node('g', 'group', { name: 'Group', children: [node('c', 'light', { name: 'Lamp' })] }),
    ])
    expect(
      [...host.querySelectorAll('[role="treeitem"]')].map((r) => r.getAttribute('aria-level')),
    ).toEqual(['1', '1', '1', '2'])
    // rename by double click
    row('a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    const input = row('a').querySelector('input')!
    // a space typed in the name stays in it (the row's own Space selects)
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    input.dispatchEvent(space)
    expect(space.defaultPrevented).toBe(false)
    input.value = 'Table top'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'rename', id: 'a', name: 'Table top' }])
    row('b').querySelector<HTMLButtonElement>('button[aria-label="Hide"]')!.click()
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'visible', id: 'b', visible: false }])
    expect(row('b').querySelector('button[aria-label="Show"]')).not.toBeNull()
    // reorder: B before A
    drag('dragstart', row('b'))
    drag('dragover', row('a'), 0)
    drag('drop', row('a'), 0)
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'move', id: 'b', index: 0 }])
    expect(doc.describe().map((n) => n.id)).toEqual(['b', 'a', 'g'])
    // reparent: A into the group
    drag('dragstart', row('a'))
    drag('dragover', row('g'), 0.5)
    drag('drop', row('g'), 0.5)
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'move', id: 'a', parent: 'g', index: 1 }])
    expect(doc.describe()[1]!.children.map((n) => n.id)).toEqual(['c', 'a'])
    // the context menu groups and duplicates
    row('b').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }),
    )
    flushSync()
    await tick()
    menuItem('Duplicate')!.click()
    await settle()
    expect(doc.log.at(-1)!.ops[0]).toMatchObject({ op: 'duplicate', id: 'b' })
    expect(doc.steps).toBe(5)
  })

  it('Properties shows every X, Y and Z value whole', async () => {
    // the rotation of a light aimed at the origin from (2, 4, 3): long decimals in a narrow row
    await open([
      node('a', 'primitive', {
        name: 'Box',
        shape: 'box',
        params: { width: 1, height: 1, depth: 1 },
        material: { color: '#cccccc', metalness: 0, roughness: 0.5 },
        position: [2.345678, 4, 3],
        rotation: [-53.130102, 21.801409, 26.565051],
      }),
    ])
    row('a').click()
    flushSync()
    const inputs = [...host.querySelectorAll<HTMLInputElement>('.s3-vec input.s3-input')]
    // metres to two decimals, degrees to one, the scale to two
    expect(inputs.map((i) => i.value)).toEqual([
      '2.35',
      '4',
      '3',
      '-53.1',
      '21.8',
      '26.6',
      '1',
      '1',
      '1',
    ])
    // the full value stays: leaving a field unchanged writes nothing
    inputs[3]!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.steps).toBe(0)
    // the row's fields leave their room to the number (no spin buttons in the X, Y, Z rows)
    expect(inputs.every((i) => i.closest('.s3-vec'))).toBe(true)
  })

  it('the properties panel edits transform, sizes and material as operations', async () => {
    await open([
      node('a', 'primitive', {
        name: 'Box',
        shape: 'box',
        params: { width: 1, height: 1, depth: 1 },
        material: { color: '#cccccc', metalness: 0, roughness: 0.5 },
      }),
    ])
    row('a').click()
    flushSync()
    const name = host.querySelector<HTMLInputElement>('.s3-props input.s3-text-input')!
    expect(name.value).toBe('Box')
    change(field('Transform', 'X'), '2.5')
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'transform', id: 'a', position: [2.5, 0, 0] }])
    change(field('Object', 'Width (m)'), '3')
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'set', id: 'a', params: { width: 3 } }])
    // a slider drag is one undo step
    const steps = doc.steps
    const metal = field('Material', 'Metalness').parentElement!.querySelector<HTMLInputElement>(
      'input[type="range"]',
    )!
    for (const v of ['0.2', '0.5', '0.8']) {
      metal.value = v
      metal.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    }
    metal.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.steps).toBe(steps + 1)
    expect(doc.describe()[0]!.material!.metalness).toBe(0.8)
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'material', id: 'a', material: { metalness: 0.8 } }])
    await handle!.undo!()
    await settle()
    expect(doc.describe()[0]!.material!.metalness).toBe(0)
    // with nothing selected: Scene
    FakeView.last!.nextPick = null
    const view = host.querySelector<HTMLElement>('.s3-viewport canvas')!
    view.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    view.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    flushSync()
    expect([...host.querySelectorAll('.s3-props h3')].map((h) => h.textContent)).toEqual(['Scene'])
  })

  it("a recipe's parameters show as sliders within their limits and rebuild the object", async () => {
    await open()
    button('Add')!.click()
    flushSync()
    await settle()
    menuItem('Table')!.click()
    await settle()
    const [table] = doc.describe()
    expect(table).toMatchObject({ kind: 'recipe', name: 'Table' })
    const sliders = [...host.querySelectorAll<HTMLInputElement>('.s3-props input[type="range"]')]
    expect(sliders.map((s) => [s.getAttribute('aria-label'), s.min, s.max, s.step])).toEqual([
      ['Width', '0.4', '3', '0.05'],
      ['Depth', '0.3', '2', '0.05'],
      ['Height', '0.3', '1.2', '0.01'],
    ])
    const steps = doc.steps
    const builds = doc.builds.get(table!.id)
    for (const v of ['1.5', '2', '9']) {
      sliders[0]!.value = v
      sliders[0]!.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    }
    // a drag rebuilds nothing until it is released
    expect(doc.builds.get(table!.id)).toBe(builds)
    expect(doc.steps).toBe(steps)
    sliders[0]!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.steps).toBe(steps + 1)
    // within its limits
    expect(doc.describe()[0]!.params!.width).toBeLessThanOrEqual(3)
    expect(doc.log.at(-1)!.ops).toEqual([
      { op: 'set', id: table!.id, params: { width: doc.describe()[0]!.params!.width } },
    ])
    expect(doc.builds.get(table!.id)).toBe(builds! + 1)
    // the panel shows the document's value after the edit and after its undo
    const number = () => host.querySelector<HTMLInputElement>('.s3-props .s3-slider + input')!
    expect(Number(number().value)).toBe(doc.describe()[0]!.params!.width)
    button('Undo')!.click()
    await settle()
    expect(number().value).toBe('1.2')
    expect(host.querySelector<HTMLInputElement>('.s3-props input[type="range"]')!.value).toBe('1.2')
  })

  it('a gizmo drag is one undo step', async () => {
    await open([node('a', 'primitive', { shape: 'box', position: [1, 0, 0] })])
    row('a').click()
    key('w')
    flushSync()
    const view = FakeView.last!
    expect(view.mode).toBe('move')
    // the view moves the object while dragging, then reports the release
    const object = doc.node('a')!
    const steps = doc.steps
    for (const x of [1.5, 2, 3]) {
      // live while dragging; the view puts the node back before it reports the release
      object.position.set(x === 3 ? 1 : x, 0, 0)
      view.options.onTransform(
        'a',
        { position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        x === 3,
      )
    }
    await settle()
    expect(doc.steps).toBe(steps + 1)
    expect(doc.describe()[0]!.position).toEqual([3, 0, 0])
    await handle!.undo!()
    await settle()
    expect(doc.describe()[0]!.position).toEqual([1, 0, 0])
  })

  it('keys choose tools, delete, duplicate, undo and redo', async () => {
    await open([node('a', 'primitive', { shape: 'box' }), node('b', 'light', { name: 'Lamp' })])
    const view = FakeView.last!
    for (const [k, mode] of [
      ['w', 'move'],
      ['e', 'rotate'],
      ['r', 'scale'],
      ['q', null],
    ] as const) {
      key(k)
      flushSync()
      expect(view.mode).toBe(mode)
    }
    expect(host.querySelector('[data-tool="select"]')!.getAttribute('aria-pressed')).toBe('true')
    row('a').click()
    key('d', { mod: true })
    await settle()
    expect(doc.describe().map((n) => n.id)).toHaveLength(3)
    const copy = doc.describe()[1]!.id
    expect(view.selected).toEqual([copy])
    key('Delete')
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['a', 'b'])
    key('z', { mod: true })
    await settle()
    expect(doc.describe()).toHaveLength(3)
    key('z', { mod: true, shift: true })
    await settle()
    expect(doc.describe()).toHaveLength(2)
    key('z', { mod: true })
    await settle()
    key('y', { mod: true })
    await settle()
    expect(doc.describe()).toHaveLength(2)
    // arrows nudge on the ground plane by the snap step
    row('a').click()
    key('ArrowRight')
    await settle()
    expect(doc.describe()[0]!.position).toEqual([0.1, 0, 0])
  })

  it('a model file dropped on the viewport joins the scene', async () => {
    await open()
    const viewport = host.querySelector<HTMLElement>('.s3-viewport')!
    const file = new File([new Uint8Array([1, 2, 3])], 'robot.glb')
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(event, { dataTransfer: { types: ['Files'], files: [file] } })
    viewport.dispatchEvent(event)
    await vi.waitFor(() =>
      expect(doc.log.at(-1)?.ops[0]).toMatchObject({
        op: 'add',
        node: { kind: 'model', asset: 'asset1', name: 'robot' },
      }),
    )
  })

  it('a narrow editor opens its panels as drawers', async () => {
    await open([node('a', 'primitive', { shape: 'box' })])
    const editor = host.querySelector('.s3-editor')!
    expect(editor.classList.contains('s3-narrow')).toBe(true) // jsdom's width is 0
    const left = host.querySelector<HTMLElement>('.s3-left')!
    expect(left.hidden).toBe(true)
    button('Outliner')!.click()
    flushSync()
    expect(left.hidden).toBe(false)
    expect(host.querySelector<HTMLElement>('.s3-right')!.hidden).toBe(true)
  })
})
