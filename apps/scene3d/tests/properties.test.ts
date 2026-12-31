// SPDX-License-Identifier: Apache-2.0
// The properties panel's controls (docs/spec/scene3d.md, The editor › Properties): each one is
// an operation of the document with the value it shows, one undo step, with the in-memory
// document and view of fake-doc.ts in place of core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { DEFAULTS, FakeDoc, FakeView, node } from './fake-doc'

let nextDoc: FakeDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? new FakeDoc(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
    primitiveDefaults: (shape: string) => DEFAULTS[shape] ?? {},
  }
})

const { mountEditor } = await import('../src/index')
type SceneNode = import('../src/core').SceneNode

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: FakeDoc

async function open(tree: SceneNode[] = []) {
  host = document.body.appendChild(document.createElement('div'))
  doc = new FakeDoc(tree)
  nextDoc = doc
  const ctx: EditorContext = {
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  handle = await mountEditor(host, ctx)
  flushSync()
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve()
    await tick()
  }
  flushSync()
}

const row = (id: string) => host.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`)!
const section = (title: string) =>
  [...host.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent === title)!
const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )
/** the number field labelled `label` in the section titled `title` */
const field = (title: string, label: string) => {
  const scrub = [...section(title).querySelectorAll('label')].find(
    (l) => l.textContent?.trim() === label,
  )!
  return document.getElementById(scrub.htmlFor) as HTMLInputElement
}
/** the checkbox whose label reads `label` in the section titled `title` */
const checkbox = (title: string, label: string) =>
  [...section(title).querySelectorAll('label')]
    .find((l) => l.textContent?.trim() === label)!
    .querySelector<HTMLInputElement>('input[type="checkbox"]')!
/** a typed value, committed as the field does on change */
async function type(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}
const hex = (rgb: string) =>
  `#${rgb
    .match(/\d+/g)!
    .slice(0, 3)
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')}`
/** opens the colour well `label` of section `title` and picks the first standard colour */
async function pickColor(title: string, label: string): Promise<string> {
  button(label, section(title))!.click()
  // the palette loads lazily after the click
  const swatch = await vi.waitFor(() => {
    flushSync()
    const found = host.querySelector<HTMLButtonElement>('.gcp-standard-row .gcp-swatch')
    expect(found).not.toBeNull()
    return found!
  })
  const picked = hex(swatch.style.background)
  swatch.click()
  await settle()
  return picked
}
/** the file picker a button opens: the test chooses `files` in it */
function choose(files: File[], run: () => void) {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: files })
    this.dispatchEvent(new Event('change'))
  })
  run()
  click.mockRestore()
}

const lastOps = () => doc.log.at(-1)!.ops
const box = (id: string) =>
  node(id, 'primitive', {
    name: 'Box',
    shape: 'box',
    params: { width: 1, height: 1, depth: 1 },
    material: { color: '#cccccc', metalness: 0, roughness: 0.5, opacity: 1 },
  })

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
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('Properties › Name and Material', () => {
  it('the Name field renames the object in one step', async () => {
    await open([box('a')])
    row('a').click()
    flushSync()
    const name = host.querySelector<HTMLInputElement>('.s3-props input.s3-text-input')!
    await type(name, '  Crate ')
    expect(lastOps()).toEqual([{ op: 'rename', id: 'a', name: 'Crate' }])
    expect(row('a').textContent).toContain('Crate')
    // an empty name or the same name changes nothing
    const steps = doc.steps
    await type(name, '   ')
    await type(name, 'Crate')
    expect(doc.steps).toBe(steps)
  })

  it('every material control sets its value as one material operation', async () => {
    await open([box('a')])
    row('a').click()
    flushSync()
    const material = () => doc.describe()[0]!.material!
    const color = await pickColor('Material', 'Color')
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { color } }])
    expect(material().color).toBe(color)
    await type(field('Material', 'Roughness'), '0.25')
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { roughness: 0.25 } }])
    const glow = await pickColor('Material', 'Glow color')
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { emissive: glow } }])
    await type(field('Material', 'Glow strength'), '3')
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { emissiveIntensity: 3 } }])
    await type(field('Material', 'Opacity'), '0.4')
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { opacity: 0.4 } }])
    checkbox('Material', 'Double-sided').click()
    await settle()
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { doubleSided: true } }])
    expect(material()).toMatchObject({
      color,
      roughness: 0.25,
      emissive: glow,
      emissiveIntensity: 3,
      opacity: 0.4,
      doubleSided: true,
    })
    // one step each: six undos give the material back
    expect(doc.steps).toBe(6)
    for (let i = 0; i < 6; i++) await handle!.undo!()
    await settle()
    expect(material()).toEqual({ color: '#cccccc', metalness: 0, roughness: 0.5, opacity: 1 })
    // the panel shows the document's values again
    expect(field('Material', 'Opacity').value).toBe('1')
    expect(checkbox('Material', 'Double-sided').checked).toBe(false)
  })

  it("Choose… sets a picture as the material's image and Remove takes it off", async () => {
    await open([box('a')])
    row('a').click()
    flushSync()
    expect(button('Remove', section('Material'))).toBeUndefined()
    choose([new File([new Uint8Array([1, 2, 3])], 'wood.png', { type: 'image/png' })], () =>
      button('Choose…', section('Material'))!.click(),
    )
    await vi.waitFor(() =>
      expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { map: 'asset1' } }]),
    )
    await settle()
    expect(doc.describe()[0]!.material!.map).toBe('asset1')
    button('Remove', section('Material'))!.click()
    await settle()
    expect(lastOps()).toEqual([{ op: 'material', id: 'a', material: { map: null } }])
    expect(doc.describe()[0]!.material!.map).toBeNull()
    expect(button('Remove', section('Material'))).toBeUndefined()
    await handle!.undo!()
    await settle()
    expect(doc.describe()[0]!.material!.map).toBe('asset1')
  })
})

describe('Properties › Light, Camera and Scene', () => {
  it('a spotlight takes its colour, intensity, range, angle, softness and shadows', async () => {
    await open()
    await doc.apply([{ op: 'add', id: 'l', node: { kind: 'light', light: 'spot' } }])
    await settle()
    row('l').click()
    flushSync()
    const light = () => doc.describe()[0]!.light!
    const color = await pickColor('Light', 'Color')
    expect(lastOps()).toEqual([{ op: 'set', id: 'l', params: { color } }])
    for (const [label, key, value] of [
      ['Intensity', 'intensity', 4.5],
      ['Range (m)', 'range', 12],
      ['Angle', 'angle', 45],
      ['Softness', 'penumbra', 0.3],
    ] as const) {
      await type(field('Light', label), String(value))
      expect(lastOps(), label).toEqual([{ op: 'set', id: 'l', params: { [key]: value } }])
    }
    checkbox('Light', 'Casts shadows').click()
    await settle()
    expect(lastOps()).toEqual([{ op: 'set', id: 'l', params: { castShadow: true } }])
    expect(light()).toEqual({
      light: 'spot',
      color,
      intensity: 4.5,
      range: 12,
      angle: 45,
      penumbra: 0.3,
      castShadow: true,
    })
    // a directional light has no range, angle or softness
    await doc.apply([{ op: 'add', id: 'd', node: { kind: 'light', light: 'directional' } }])
    await settle()
    row('d').click()
    flushSync()
    const labels = [...section('Light').querySelectorAll('label')].map((l) => l.textContent?.trim())
    expect(labels).not.toContain('Range (m)')
    expect(labels).not.toContain('Angle')
  })

  it('3D: rotation, spot angle and field of view show ° inside, never in their label', async () => {
    await open()
    await doc.apply([
      { op: 'add', id: 'l', node: { kind: 'light', light: 'spot' } },
      { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
    ])
    await settle()
    const unit = (input: HTMLInputElement) =>
      document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent
    row('l').click()
    flushSync()
    const rotation = host.querySelector<HTMLElement>('[role="group"][aria-label="Rotation"]')!
    const axes = [...rotation.querySelectorAll<HTMLInputElement>('input[type="number"]')]
    expect(axes.map(unit)).toEqual(['°', '°', '°'])
    expect(unit(field('Light', 'Angle'))).toBe('°')
    // a field without an angle shows none
    expect(unit(field('Light', 'Intensity'))).toBeUndefined()
    row('c').click()
    flushSync()
    expect(unit(field('Camera', 'Field of view'))).toBe('°')
  })

  it('a camera takes its kind, lens, size and clipping, looks through and becomes the render camera', async () => {
    await open()
    await doc.apply([{ op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } }])
    await settle()
    row('c').click()
    flushSync()
    const camera = () => doc.describe()[0]!.camera!
    await type(field('Camera', 'Field of view'), '35')
    expect(lastOps()).toEqual([{ op: 'set', id: 'c', params: { fov: 35 } }])
    await type(field('Camera', 'Near (m)'), '0.5')
    expect(lastOps()).toEqual([{ op: 'set', id: 'c', params: { near: 0.5 } }])
    await type(field('Camera', 'Far (m)'), '80')
    expect(lastOps()).toEqual([{ op: 'set', id: 'c', params: { far: 80 } }])
    // the camera kind is the shared Select (a LazySelect: Select loaded, then its list)
    await loadSelect()
    await settle()
    section('Camera').querySelector<HTMLButtonElement>('[role="combobox"]')!.click()
    flushSync()
    section('Camera')
      .querySelector<HTMLElement>('[role="option"][data-value="orthographic"]')!
      .click()
    await settle()
    expect(lastOps()).toEqual([{ op: 'set', id: 'c', params: { camera: 'orthographic' } }])
    // the Select keeps the focus after the pick: Undo and Redo act there
    for (const [key, kind] of [
      ['z', 'perspective'],
      ['y', 'orthographic'],
    ]) {
      section('Camera')
        .querySelector('[role="combobox"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
      await settle()
      expect(camera().camera).toBe(kind)
    }
    // an orthographic camera has a size in place of a field of view
    await type(field('Camera', 'Size (m)'), '8')
    expect(lastOps()).toEqual([{ op: 'set', id: 'c', params: { size: 8 } }])
    expect(camera()).toEqual({ camera: 'orthographic', fov: 35, size: 8, near: 0.5, far: 80 })
    // Look through: the view draws from the camera node until it is pressed again
    const view = FakeView.last!
    const look = button('Look through', section('Camera'))!
    look.click()
    flushSync()
    expect(look.getAttribute('aria-pressed')).toBe('true')
    expect(view.camera).toMatchObject({ position: expect.anything(), userData: expect.anything() })
    look.click()
    flushSync()
    expect(view.camera).toBeNull()
    expect(look.getAttribute('aria-pressed')).toBe('false')
    // Use as render camera: the scene's setting, one step, and off again
    const render = button('Use as render camera', section('Camera'))!
    render.click()
    await settle()
    expect(lastOps()).toEqual([{ op: 'scene', activeCamera: 'c' }])
    expect(doc.scene.activeCamera).toBe('c')
    expect(render.getAttribute('aria-pressed')).toBe('true')
    render.click()
    await settle()
    expect(doc.scene.activeCamera).toBeNull()
  })

  it('with nothing selected, Ambient light and Ambient color set the scene', async () => {
    await open()
    await type(field('Scene', 'Ambient light'), '1.5')
    expect(lastOps()).toEqual([{ op: 'scene', ambient: 1.5 }])
    const color = await pickColor('Scene', 'Ambient color')
    expect(lastOps()).toEqual([{ op: 'scene', ambientColor: color }])
    expect(doc.scene).toMatchObject({ ambient: 1.5, ambientColor: color })
    // a drag of the slider is one step
    const steps = doc.steps
    const slider = section('Scene').querySelector<HTMLInputElement>(
      'input[type="range"][aria-label="Ambient light"]',
    )!
    for (const v of ['2', '2.5', '3']) {
      slider.value = v
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    }
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(doc.steps).toBe(steps + 1)
    expect(doc.scene.ambient).toBe(3)
    await handle!.undo!()
    await settle()
    expect(doc.scene.ambient).toBe(1.5)
  })
})
