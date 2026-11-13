// SPDX-License-Identifier: Apache-2.0
// Edit mode and Boolean (docs/spec/scene3d.md, Phase 2: modelling) with the real SceneDoc and a
// view without WebGL whose edit overlay answers picks the test sets.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { BoxGeometry } from 'three'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { fromGeometry, type MeshSelection } from '@gladoffice/scene3d-core/mesh'
import type { EditPick } from '@gladoffice/scene3d-core/view'
import { FakeView } from './fake-doc'

/** the edit overlay of a view without WebGL: picks are what the test sets */
class FakeOverlay {
  nextPick: EditPick | null = null
  shown: MeshSelection | null = null
  disposed = false
  show(_object: unknown, _mesh: unknown, selection: MeshSelection | null) {
    this.shown = selection
  }
  pick() {
    return this.nextPick
  }
  selectionOf(pick: EditPick): MeshSelection {
    if (pick.kind === 'vertex') return { mode: 'vertex', verts: [pick.vertex] }
    if (pick.kind === 'edge') return { mode: 'edge', edges: [pick.edge] }
    return { mode: 'face', faces: [pick.face] }
  }
  projectedPoints() {
    return new Float32Array(0)
  }
  onDrag() {}
  dispose() {
    this.disposed = true
  }
}
class EditView extends FakeView {
  static overlay: FakeOverlay | undefined
  async editOverlay() {
    return (EditView.overlay = new FakeOverlay())
  }
}

let nextDoc: SceneDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? SceneDoc.create(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new EditView(options),
  }
})

const { mountEditor } = await import('../src/index')

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: SceneDoc

async function open(nodes: [string, [number, number, number]][]) {
  doc = SceneDoc.create()
  await doc.apply(
    nodes.map(([id, position]) => ({
      op: 'add' as const,
      id,
      node: { kind: 'primitive' as const, shape: 'box' as const, position },
    })),
  )
  nextDoc = doc
  host = document.body.appendChild(document.createElement('div'))
  const context: EditorContext = {
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  handle = await mountEditor(host, context)
  flushSync()
}

/** waits until `done` holds (dynamic imports and queued edits run meanwhile) */
async function until(done: () => boolean) {
  const end = Date.now() + 20_000
  while (!done() && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 5))
    await tick()
    flushSync()
  }
  expect(done()).toBe(true)
}

const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )
const status = () => host.querySelector('.s3-edit-status')?.textContent ?? ''
const viewport = () => host.querySelector<HTMLElement>('.s3-viewport')!
function key(key: string, options: { mod?: boolean; shift?: boolean } = {}) {
  host.querySelector('.s3-editor')!.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      shiftKey: options.shift ?? false,
      ctrlKey: Boolean(options.mod && !IS_MAC),
      metaKey: Boolean(options.mod && IS_MAC),
    }),
  )
  flushSync()
}
/** a click in the viewport: the view picks `id` (object mode), the overlay `pick` (edit mode) */
function click(id: string | null, pick: EditPick | null = null, shift = false) {
  FakeView.last!.nextPick = id
  if (EditView.overlay) EditView.overlay.nextPick = pick
  const view = viewport().querySelector('canvas')!
  view.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, shiftKey: shift }))
  view.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, shiftKey: shift }))
  flushSync()
}
/** a mouse click on a control: its press and release bubble through the viewport first */
function press(control: HTMLElement) {
  // nothing of the mesh is under the control
  if (EditView.overlay) EditView.overlay.nextPick = null
  control.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
  control.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
  control.click()
  flushSync()
}
/** edit mode on the cube `id`, past the notice */
async function enter(id: string) {
  click(id)
  key('Tab')
  await until(() => Boolean(host.querySelector('.s3-edit-notice')))
  button('Edit mesh', host.querySelector('.s3-edit-notice')!)!.click()
  await until(() => status().includes('Faces'))
}
const kindOf = (id: string) => doc.describe().find((n) => n.id === id)?.kind

beforeEach(() => {
  EditView.overlay = undefined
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

describe('edit mode', () => {
  it('tab enters and leaves edit mode', async () => {
    await open([['c', [0, 0, 0]]])
    // nothing selected: Tab moves the focus, Edit mesh gives a note, no edit mode
    key('Tab')
    expect(host.querySelector('.s3-message')).toBeNull()
    button('Edit mesh')!.click()
    await until(() => host.textContent!.includes('Select one shape'))
    await enter('c')
    expect(status()).toContain('Vertices 0/8 · Edges 0/12 · Faces 0/6')
    expect(button('Edit mesh')!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('[role="toolbar"][aria-label="Mesh tools"]')).not.toBeNull()
    // tips name the platform's own modifier, as the shell does
    expect(button('Bevel')!.title).toBe(IS_MAC ? 'Bevel (⌘B)' : 'Bevel (Ctrl+B)')
    expect(button('Loop cut')!.title).toBe(IS_MAC ? 'Loop cut (⌘R)' : 'Loop cut (Ctrl+R)')
    // entering changes nothing yet: the cube is still a shape
    expect(kindOf('c')).toBe('primitive')
    key('3')
    click(null, { kind: 'face', face: 1 })
    expect(status()).toContain('Faces 1/6')
    key('a', { mod: true })
    expect(status()).toContain('Faces 6/6')
    // E is Extrude in edit mode; T chooses Rotate
    key('t')
    await until(() => FakeView.last!.mode === 'rotate')
    key('Tab')
    flushSync()
    expect(host.querySelector('.s3-edit-status')).toBeNull()
    expect(EditView.overlay!.disposed).toBe(true)
    expect(button('Edit mesh')!.getAttribute('aria-pressed')).toBe('false')
    // Escape leaves too, also from the notice
    key('Tab')
    await until(() => Boolean(host.querySelector('.s3-edit-notice')))
    key('Escape')
    flushSync()
    expect(host.querySelector('.s3-edit-notice')).toBeNull()
    await enter('c')
    key('Escape')
    flushSync()
    expect(host.querySelector('.s3-edit-strip')).toBeNull()
  })

  it('extrude from the tool strip is one undo step', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    click(null, { kind: 'face', face: 2 })
    expect(status()).toContain('Faces 1/6')
    // the tool strip is over the view: its click keeps the selection (no pick behind it)
    press(button('Extrude')!)
    const panel = host.querySelector('.s3-edit-panel')!
    expect(panel.textContent).toContain('Distance (m)')
    // the preview is on the mesh, not in the history
    expect(status()).toContain('/10')
    expect(kindOf('c')).toBe('primitive')
    button('Apply', panel)!.click()
    await until(() => kindOf('c') === 'model')
    await until(() => !host.querySelector('.s3-edit-panel'))
    expect(fromGeometry(meshOf('c')).faces).toHaveLength(10)
    // the new face stays selected
    expect(status()).toContain('Faces 1/10')
    // one undo gives the cube back, as a shape; the add is the step before
    expect(await handle!.undo!()).toBe(true)
    await until(() => kindOf('c') === 'primitive')
    expect(fromGeometry(meshOf('c')).faces).toHaveLength(6)
    expect(status()).toContain('/6')
    expect(await handle!.undo!()).toBe(true)
    await until(() => doc.describe().length === 0)
    expect(doc.canUndo).toBe(false)
  })

  it('a refused bevel shows its reason', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    const before = meshOf('c')
    const face = fromGeometry(before).faces[0]!
    key('2')
    click(null, { kind: 'edge', edge: [face.v[0]!, face.v[1]!] })
    expect(status()).toContain('Edges 1/12')
    key('b', { mod: true })
    flushSync()
    const panel = host.querySelector<HTMLElement>('.s3-edit-panel')!
    expect(panel.getAttribute('aria-label')).toBe('Bevel')
    const label = [...panel.querySelectorAll('label')].find((l) => l.textContent === 'Width (m)')!
    const input = document.getElementById(label.htmlFor) as HTMLInputElement
    input.value = '5'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const alert = panel.querySelector('[role="alert"]')!
    expect(alert.textContent!.length).toBeGreaterThan(10)
    expect(button('Apply', panel)!.disabled).toBe(true)
    // the mesh is as it was, and Escape closes the panel without a step
    expect(meshOf('c')).toBe(before)
    key('Escape')
    flushSync()
    expect(host.querySelector('.s3-edit-panel')).toBeNull()
    expect(host.querySelector('.s3-edit-strip')).not.toBeNull()
    expect(kindOf('c')).toBe('primitive')
    expect(meshOf('c')).toBe(before)
  })

  it('boolean of two cubes leaves one node', async () => {
    await open([
      ['a', [0, 0, 0]],
      ['b', [0.5, 0.25, 0]],
    ])
    click('a')
    // Boolean keeps its place in the toolbar, off until two shapes are selected
    expect(button('Boolean')!.disabled).toBe(true)
    expect(button('Boolean')!.title).toContain('two selected objects')
    click('b', null, true)
    expect(button('Boolean')!.disabled).toBe(false)
    button('Boolean')!.click()
    flushSync()
    const item = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (b) => b.textContent?.trim() === 'Subtract the second from the first',
    )!
    item.click()
    await until(() => doc.describe().length === 1)
    expect(doc.describe()[0]).toMatchObject({ id: 'a', kind: 'model' })
    expect(
      host.querySelector('[role="treeitem"][data-id="a"]')!.getAttribute('aria-selected'),
    ).toBe('true')
    expect(await handle!.undo!()).toBe(true)
    await until(() => doc.describe().length === 2)
    // the outliner's context menu has it too
    click('a')
    click('b', null, true)
    const row = host.querySelector<HTMLElement>('[role="treeitem"][data-id="b"]')!
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    const union = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (b) => b.textContent?.trim() === 'Union',
    )!
    union.click()
    await until(() => doc.describe().length === 1)
    expect(doc.describe()[0]).toMatchObject({ id: 'a', kind: 'model' })
  })
})

describe('the first open', () => {
  it("edit mode stays out of the editor's first open", () => {
    const sources = import.meta.glob<string>(['../src/**/*.{ts,svelte}', '!../src/editmode/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    for (const [path, code] of Object.entries(sources)) {
      // only type imports, and the dynamic import of the controller
      for (const line of code.split('\n').filter((l) => /from '\.\/editmode/.test(l)))
        expect(line, path).toMatch(/^import type /)
      expect(code, path).not.toMatch(/@gladoffice\/scene3d-core\/mesh/)
    }
    expect(sources['../src/controller.svelte.ts']).toContain("await import('./editmode')")
    // in core: the document and the view load the mesh code and the overlay on use
    const core = import.meta.glob<string>(
      [
        '../../../packages/scene3d-core/src/doc/doc.ts',
        '../../../packages/scene3d-core/src/view/scene-view.ts',
      ],
      { query: '?raw', import: 'default', eager: true },
    )
    const [docTs, viewTs] = Object.values(core)
    expect(docTs).toContain("await import('./mesh-node')")
    expect(docTs).not.toMatch(/from '\.\/mesh-node'|from '\.\.\/mesh/)
    expect(viewTs).toContain("await import('./edit-overlay')")
    expect(viewTs).not.toMatch(/^import \{[^}]*\} from '\.\/edit-overlay'/m)
  })
})

/** the geometry of node `id`'s mesh */
function meshOf(id: string) {
  return (doc.node(id) as unknown as { geometry: BoxGeometry }).geometry
}
