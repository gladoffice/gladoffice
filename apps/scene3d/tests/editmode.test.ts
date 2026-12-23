// SPDX-License-Identifier: Apache-2.0
// Edit mode and Boolean (docs/spec/scene3d.md, Phase 2: modelling) with the real SceneDoc and a
// view without WebGL whose edit overlay answers picks the test sets.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { Box3, BoxGeometry, Vector3 } from 'three'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { triangles } from '@gladoffice/scene3d-core/io'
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

  it('Intersect from the Boolean menu keeps only the overlap, one undo step', async () => {
    await open([
      ['a', [0, 0, 0]],
      ['b', [0.5, 0.25, 0]],
    ])
    click('a')
    click('b', null, true)
    button('Boolean')!.click()
    flushSync()
    ;[...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((b) => b.textContent?.trim() === 'Intersect')!
      .click()
    await until(() => doc.describe().length === 1)
    expect(doc.describe()[0]).toMatchObject({ id: 'a', kind: 'model' })
    const size = new Box3()
      .setFromObject(doc.node('a')!)
      .getSize(new Vector3())
      .toArray()
      .map((v) => Math.round(v * 1000) / 1000)
    expect(size).toEqual([0.5, 0.75, 1])
    expect(await handle!.undo!()).toBe(true)
    await until(() => doc.describe().length === 2)
    expect(doc.describe().map((n) => n.kind)).toEqual(['primitive', 'primitive'])
  })
})

/** the signed volume of node `id`'s mesh: negative when its faces point inwards */
function volumeOf(id: string) {
  const mesh = fromGeometry(meshOf(id))
  const p = (v: number) => mesh.positions.slice(3 * v, 3 * v + 3) as [number, number, number]
  let sum = 0
  for (const face of mesh.faces)
    for (let i = 1; i + 1 < face.v.length; i++) {
      const [a, b, c] = [p(face.v[0]!), p(face.v[i]!), p(face.v[i + 1]!)]
      sum +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) -
          a[1] * (b[0] * c[2] - b[2] * c[0]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6
    }
  return sum
}
/** whether every normal of node `id`'s geometry is along an axis (flat shading of a cube) */
function flatNormals(id: string) {
  const normals = meshOf(id).getAttribute('normal').array as ArrayLike<number>
  return Array.from(normals).every((n) => Math.abs(Math.abs(n) - 0.5) > 0.4)
}
const counts = () => {
  const mesh = fromGeometry(meshOf('c'))
  return { verts: mesh.positions.length / 3, faces: mesh.faces.length }
}
/** the cube's first face, one of its edges and one of its corners */
const first = () => {
  const face = fromGeometry(meshOf('c')).faces[0]!
  return { edge: [face.v[0]!, face.v[1]!] as [number, number], vertex: face.v[0]! }
}
/** one undo gives the cube back as the shape it was */
async function undoToCube() {
  expect(await handle!.undo!()).toBe(true)
  await until(() => kindOf('c') === 'primitive')
  expect(counts()).toEqual({ verts: 8, faces: 6 })
}
const menuItem = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === name,
  )

describe('edit mode tools', () => {
  it('Subdivide, Flip normals, Recalculate normals, Smooth and Flat shading are one undo step each', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    press(button('Subdivide')!)
    await until(() => kindOf('c') === 'model')
    // one quad into four, and midpoints in its four neighbours
    expect(counts()).toEqual({ verts: 13, faces: 9 })
    expect(status()).toContain('Faces 4/9')
    await undoToCube()

    key('a', { mod: true })
    expect(volumeOf('c')).toBeCloseTo(1)
    press(button('Flip normals')!)
    await until(() => kindOf('c') === 'model')
    expect(volumeOf('c')).toBeCloseTo(-1)
    press(button('Recalculate normals')!)
    await until(() => volumeOf('c') > 0)
    expect(volumeOf('c')).toBeCloseTo(1)
    // each was its own step
    expect(await handle!.undo!()).toBe(true)
    await until(() => volumeOf('c') < 0)
    await undoToCube()

    key('a', { mod: true })
    expect(flatNormals('c')).toBe(true)
    press(button('Smooth shading')!)
    await until(() => kindOf('c') === 'model')
    expect(flatNormals('c')).toBe(false)
    press(button('Flat shading')!)
    await until(() => flatNormals('c'))
    expect(await handle!.undo!()).toBe(true)
    await until(() => !flatNormals('c'))
    await undoToCube()
  })

  it('Inset (I) and Bevel (Ctrl+B) apply from their panel by Enter or Apply, one undo step each', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    key('i')
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    expect(panel()!.getAttribute('aria-label')).toBe('Inset')
    expect(button('Inset')!.getAttribute('aria-pressed')).toBe('true')
    // the preview is not a step yet
    expect(kindOf('c')).toBe('primitive')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !panel())
    expect(counts()).toEqual({ verts: 12, faces: 10 })
    expect(volumeOf('c')).toBeCloseTo(1)
    await undoToCube()

    key('2')
    click(null, { kind: 'edge', edge: first().edge })
    key('b', { mod: true })
    expect(panel()!.getAttribute('aria-label')).toBe('Bevel')
    button('Apply', panel()!)!.click()
    await until(() => kindOf('c') === 'model' && !panel())
    // one segment: one new face, two new corners, and the cut-off prism of width 0.05
    expect(counts()).toEqual({ verts: 10, faces: 7 })
    expect(volumeOf('c')).toBeCloseTo(1 - 0.05 * 0.05 * 0.5)
    await undoToCube()
  })

  it('Loop cut (Ctrl+R) and Merge (M) apply from their panel, one undo step each', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('2')
    click(null, { kind: 'edge', edge: first().edge })
    key('r', { mod: true })
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    expect(panel()!.getAttribute('aria-label')).toBe('Loop cut')
    button('Apply', panel()!)!.click()
    await until(() => kindOf('c') === 'model' && !panel())
    // one cut around the ring of four faces
    expect(counts()).toEqual({ verts: 12, faces: 10 })
    await undoToCube()

    key('1')
    expect(button('Vertices')!.getAttribute('aria-pressed')).toBe('true')
    const [a, b] = first().edge
    click(null, { kind: 'vertex', vertex: a })
    click(null, { kind: 'vertex', vertex: b }, true)
    expect(status()).toContain('Vertices 2/8')
    key('m')
    expect(panel()!.getAttribute('aria-label')).toBe('Merge')
    button('Apply', panel()!)!.click()
    await until(() => kindOf('c') === 'model' && !panel())
    expect(counts()).toEqual({ verts: 7, faces: 6 })
    await undoToCube()
  })

  it("Enter on a panel's closed Select applies, as on a native select; in its open list it picks", async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('1')
    const [a, b] = first().edge
    click(null, { kind: 'vertex', vertex: a })
    click(null, { kind: 'vertex', vertex: b }, true)
    key('m')
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    const at = panel()!.querySelector<HTMLButtonElement>('[role="combobox"]')!
    // the open list's Enter picks the row and leaves the panel open
    at.click()
    flushSync()
    const last = panel()!.querySelector<HTMLButtonElement>('[role="option"][data-value="last"]')!
    last.focus()
    const pickKey = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    last.dispatchEvent(pickKey)
    expect(pickKey.defaultPrevented).toBe(false)
    last.click()
    flushSync()
    expect(at.getAttribute('aria-expanded')).toBe('false')
    expect(at.value).toBe('last')
    expect(panel()).not.toBeNull()
    // Enter on the closed field applies the tool and opens no list
    const enterKey = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    at.dispatchEvent(enterKey)
    expect(enterKey.defaultPrevented).toBe(true)
    await until(() => kindOf('c') === 'model' && !panel())
    expect(counts()).toEqual({ verts: 7, faces: 6 })
    await undoToCube()
  })

  it('the Delete menu (X, Delete) deletes vertices, edges or faces or dissolves; Fill (F) closes a hole', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    const menu = () => host.querySelector('.s3-edit-menu[role="menu"]')
    // X opens the menu and Escape closes it, staying in edit mode
    key('x')
    expect(menu()).not.toBeNull()
    expect(button('Delete or dissolve')!.getAttribute('aria-expanded')).toBe('true')
    key('Escape')
    expect(menu()).toBeNull()
    expect(host.querySelector('.s3-edit-strip')).not.toBeNull()

    key('1')
    click(null, { kind: 'vertex', vertex: first().vertex })
    key('Delete')
    menuItem('Delete vertices')!.click()
    await until(() => kindOf('c') === 'model')
    expect(menu()).toBeNull()
    expect(counts()).toEqual({ verts: 7, faces: 3 })
    await undoToCube()

    key('2')
    click(null, { kind: 'edge', edge: first().edge })
    key('x')
    menuItem('Delete edges')!.click()
    await until(() => kindOf('c') === 'model')
    expect(counts()).toEqual({ verts: 8, faces: 4 })
    await undoToCube()

    click(null, { kind: 'edge', edge: first().edge })
    press(button('Delete or dissolve')!)
    menuItem('Dissolve')!.click()
    await until(() => kindOf('c') === 'model')
    // the edge's two faces are one
    expect(counts()).toEqual({ verts: 8, faces: 5 })
    await undoToCube()

    key('3')
    click(null, { kind: 'face', face: 0 })
    key('x')
    menuItem('Delete faces')!.click()
    await until(() => kindOf('c') === 'model')
    expect(counts()).toEqual({ verts: 8, faces: 5 })
    expect(Math.abs(volumeOf('c'))).toBeLessThan(1)
    // the open edges, all selected, filled again: a closed cube in one more step
    key('2')
    key('a', { mod: true })
    key('f')
    await until(() => counts().faces === 6)
    expect(volumeOf('c')).toBeCloseTo(1)
    expect(await handle!.undo!()).toBe(true)
    await until(() => counts().faces === 5)
    await undoToCube()
  })

  it('a refused tool without parameters says why in a panel that Close shuts', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('1')
    click(null, { kind: 'vertex', vertex: first().vertex })
    // one corner is no hole to fill
    press(button('Fill')!)
    const panel = host.querySelector<HTMLElement>('.s3-edit-panel')!
    expect(panel.getAttribute('aria-label')).toBe('Fill')
    expect(panel.querySelector('[role="alert"]')!.textContent!.length).toBeGreaterThan(5)
    button('Close', panel)!.click()
    flushSync()
    expect(host.querySelector('.s3-edit-panel')).toBeNull()
    expect(kindOf('c')).toBe('primitive')
    expect(doc.canUndo).toBe(true)
    expect(counts()).toEqual({ verts: 8, faces: 6 })
  })

  it("a panel's Cancel puts the mesh back; Ctrl+Z with a panel open cancels it, then undoes; Ctrl+Y redoes", async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    press(button('Extrude')!)
    // the preview shows on the mesh
    expect(counts()).toEqual({ verts: 12, faces: 10 })
    button('Cancel', panel()!)!.click()
    flushSync()
    expect(panel()).toBeNull()
    expect(counts()).toEqual({ verts: 8, faces: 6 })
    // an inset applied, then an extrude previewed: Ctrl+Z drops the preview and undoes the inset
    key('i')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !panel())
    key('e')
    expect(panel()!.getAttribute('aria-label')).toBe('Extrude')
    key('z', { mod: true })
    await until(() => kindOf('c') === 'primitive')
    expect(panel()).toBeNull()
    expect(counts()).toEqual({ verts: 8, faces: 6 })
    key('y', { mod: true })
    await until(() => kindOf('c') === 'model')
    expect(counts()).toEqual({ verts: 12, faces: 10 })
    // Ctrl+D duplicates nothing while a mesh is edited
    key('d', { mod: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(doc.describe().map((n) => n.id)).toEqual(['c'])
  })

  it('Quick Access Undo over a preview drops it first, and a save holds the undone mesh', async () => {
    // Codex r13 P1
    await open([['c', [0, 0, 0]]])
    const cube = await doc.save()
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    key('i')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !panel())
    key('e')
    expect(panel()!.getAttribute('aria-label')).toBe('Extrude')
    button('Undo', host.querySelector('.gladoffice-quick-access')!)!.click()
    await until(() => kindOf('c') === 'primitive')
    expect(panel()).toBeNull()
    expect(counts()).toEqual({ verts: 8, faces: 6 })
    expect(await doc.save()).toEqual(cube)
  })

  it('a save takes the committed mesh, never a live preview', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    // an edited mesh: a cube still a primitive is written by its parameters
    key('i')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !host.querySelector('.s3-edit-panel'))
    const committed = triangles(doc.node('c')!)
    key('e')
    const previewed = triangles(doc.node('c')!)
    expect(previewed).toBeGreaterThan(committed)
    const capture = await handle!.save()
    const saved = await SceneDoc.open(capture.bytes, 'scene.glb')
    expect(triangles(saved.root)).toBe(committed)
    // the panel and its preview stay
    expect(host.querySelector('.s3-edit-panel')).not.toBeNull()
    expect(triangles(doc.node('c')!)).toBe(previewed)
  })

  it('a preview opened while a save writes is not in its file', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    key('i')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !host.querySelector('.s3-edit-panel'))
    const committed = triangles(doc.node('c')!)
    // Extrude pressed between the writer's awaits
    const write = doc.save.bind(doc)
    vi.spyOn(doc, 'save').mockImplementation(() => {
      key('e')
      return write()
    })
    const capture = await handle!.save()
    const saved = await SceneDoc.open(capture.bytes, 'scene.glb')
    expect(triangles(saved.root)).toBe(committed)
    // the preview shows once the file is written
    expect(triangles(doc.node('c')!)).toBeGreaterThan(committed)
  })

  /** during the next save: `act` between the writer's awaits */
  function whileSaving(act: () => void | Promise<void>) {
    const write = doc.save.bind(doc)
    vi.spyOn(doc, 'save').mockImplementationOnce(async () => {
      await act()
      return write()
    })
  }
  /** Extrude's panel open on face 0: a preview on the mesh */
  function extrudeFace() {
    key('3')
    click(null, { kind: 'face', face: 0 })
    key('e')
    expect(host.querySelector('.s3-edit-panel')).not.toBeNull()
  }
  /** a model of two boxes, `m` */
  async function openTwoParts() {
    const two = SceneDoc.create()
    for (const x of [0, 3])
      await two.apply([
        { op: 'add', node: { kind: 'primitive', shape: 'box', position: [x, 0, 0] } },
      ])
    const bytes = await two.save()
    await open([])
    const asset = await doc.addAsset(bytes, 'two.glb')
    await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset } }])
    flushSync()
  }
  async function editModel() {
    click('m')
    key('Tab')
    await until(() => status().includes('Faces'))
  }

  it('edit mode entered while a save writes keeps its preview out of the file', async () => {
    await openTwoParts()
    const committed = triangles(doc.node('m')!)
    whileSaving(async () => {
      await editModel()
      extrudeFace()
    })
    const saved = await SceneDoc.open((await handle!.save()).bytes, 'scene.glb')
    expect(triangles(saved.root)).toBe(committed)
    expect(triangles(doc.node('m')!)).toBeGreaterThan(committed)
  })

  it('a preview on another part chosen while a save writes shows once the file is written', async () => {
    await openTwoParts()
    await editModel()
    const committed = triangles(doc.node('m')!)
    whileSaving(() => {
      host.querySelector<HTMLElement>('[role="combobox"][aria-labelledby*="-part"]')!.click()
      flushSync()
      host.querySelector<HTMLElement>('[role="option"][data-value="1"]')!.click()
      flushSync()
      extrudeFace()
    })
    const saved = await SceneDoc.open((await handle!.save()).bytes, 'scene.glb')
    expect(triangles(saved.root)).toBe(committed)
    expect(triangles(doc.node('m')!)).toBeGreaterThan(committed)
  })

  it('an export takes the committed mesh, never a live preview', async () => {
    await openTwoParts()
    await editModel()
    const committed = await handle!.exportAs!('stl')
    extrudeFace()
    expect((await handle!.exportAs!('stl')).bytes).toEqual(committed.bytes)
    expect(host.querySelector('.s3-edit-panel')).not.toBeNull()
  })

  it("a capture waits for an agent's queued operation before it reads the revision", async () => {
    await open([['c', [0, 0, 0]]])
    // an agent's operation, still building when Save is pressed
    const building = doc.apply([
      { op: 'add', id: 'd', node: { kind: 'primitive', shape: 'box', position: [2, 0, 0] } },
    ])
    const capture = await handle!.save()
    await building
    const saved = await SceneDoc.open(capture.bytes, 'scene.glb')
    expect(saved.describe()).toHaveLength(2)
    expect(capture.rev).toBe(1)
  })

  it('a mesh deleted under a preview and brought back by Undo saves its next edit', async () => {
    // Codex r15 P1: a command that removes or replaces the mesh drops the preview first, as
    // Undo does; a stale override would make the save write the pre-preview geometry
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    const panel = () => host.querySelector<HTMLElement>('.s3-edit-panel')
    key('i')
    key('Enter')
    await until(() => kindOf('c') === 'model' && !panel())
    key('e')
    expect(panel()!.getAttribute('aria-label')).toBe('Extrude')
    // the Outliner's Delete, then Undo
    await doc.apply([{ op: 'remove', id: 'c' }], 'Delete')
    await until(() => !doc.node('c'))
    doc.undo()
    await until(() => Boolean(doc.node('c')))
    click('c')
    key('Tab')
    await until(() => status().includes('Faces'))
    key('3')
    click(null, { kind: 'face', face: 0 })
    press(button('Subdivide')!)
    const before = triangles(doc.node('c')!)
    await until(() => triangles(doc.node('c')!) > before)
    const saved = await SceneDoc.open(await doc.save(), 'scene.glb')
    expect(triangles(saved.root)).toBe(triangles(doc.root))
  })

  it('L selects the linked part; Shift+click toggles; a box drag selects what it holds', async () => {
    await open([['c', [0, 0, 0]]])
    await enter('c')
    key('3')
    click(null, { kind: 'face', face: 0 })
    key('l')
    expect(status()).toContain('Faces 6/6')
    // Shift+click takes one off and puts it back
    click(null, { kind: 'face', face: 0 }, true)
    expect(status()).toContain('Faces 5/6')
    click(null, { kind: 'face', face: 0 }, true)
    expect(status()).toContain('Faces 6/6')
    // a drag from empty space: the four corners projected inside the box are taken
    const overlay = EditView.overlay!
    overlay.nextPick = null
    const inside = new Set(fromGeometry(meshOf('c')).faces[0]!.v)
    overlay.projectedPoints = () =>
      Float32Array.from(
        Array.from({ length: 8 }, (_, v) => (inside.has(v) ? [50, 50] : [500, 500])).flat(),
      )
    key('1')
    const canvas = viewport().querySelector('canvas')!
    canvas.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
    )
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }))
    flushSync()
    expect(host.querySelector('.s3-edit-rect')).not.toBeNull()
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 100, clientY: 100 }))
    flushSync()
    expect(host.querySelector('.s3-edit-rect')).toBeNull()
    expect(status()).toContain('Vertices 4/8')
  })

  it("the notice's Cancel leaves edit mode and the shape as it was", async () => {
    await open([['c', [0, 0, 0]]])
    click('c')
    key('Tab')
    await until(() => Boolean(host.querySelector('.s3-edit-notice')))
    button('Cancel', host.querySelector('.s3-edit-notice')!)!.click()
    flushSync()
    expect(host.querySelector('.s3-edit-notice')).toBeNull()
    expect(host.querySelector('.s3-edit-strip')).toBeNull()
    expect(button('Edit mesh')!.getAttribute('aria-pressed')).toBe('false')
    expect(kindOf('c')).toBe('primitive')
    // Enter on the notice proceeds into edit mode
    key('Tab')
    await until(() => Boolean(host.querySelector('.s3-edit-notice')))
    key('Enter')
    await until(() => status().includes('Faces'))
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
