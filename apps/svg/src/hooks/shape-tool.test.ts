// SPDX-License-Identifier: Apache-2.0
// The Basic shapes tool on the canvas: the flyout, drawing, resizing and the yellow handles
// (docs/spec/svg-editor.md, Basic shapes).
import { artboardStringsIn } from '@gladoffice/artboard/strings-in'
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGroup } from '../model/factories'
import type { SceneNode, ShapeNode } from '../model/types'
import { rect } from '../bones/testing'
import { MAX_SHAPE_SIZE } from '../model/factories'
import { applyMatrix, matrixForTransform } from '../model/geometry'
import { loadShapeKit, shapeKit } from '../shapes/lazy.svelte'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { enterMode } from '../store/mode'
import { mountApp, stubCanvasLayout } from './test/app-testing'

// a dictionary fetch that fails (offline)
const offline = vi.hoisted(() => ({ on: false }))
vi.mock('@gladoffice/artboard/strings-in', async (original) => {
  const real = await original<typeof import('@gladoffice/artboard/strings-in')>()
  return {
    ...real,
    artboardStringsIn: (lang: string) =>
      offline.on ? Promise.reject(new Error('offline')) : real.artboardStringsIn(lang),
  }
})

beforeEach(stubCanvasLayout)
afterEach(() => {
  offline.on = false
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function added(app: ReturnType<typeof mountApp>): SceneNode {
  const ids = app.editor.selection.selectedIds
  expect(ids).toHaveLength(1)
  return app.project().nodes[ids[0]!]!
}

/** Opens the flyout and picks `shapeId` once the gallery has arrived. */
async function pick(app: ReturnType<typeof mountApp>, shapeId: string) {
  app.view.getByRole('button', { name: 'Basic shapes' }).click()
  flushSync()
  // the first import of the gallery is cold
  await vi.waitFor(
    () => {
      flushSync()
      expect(document.querySelector(`.shapes-flyout [data-shape="${shapeId}"]`)).not.toBeNull()
    },
    { timeout: 20_000 },
  )
  document.querySelector<HTMLButtonElement>(`.shapes-flyout [data-shape="${shapeId}"]`)!.click()
  flushSync()
}

/** The selected shape's first yellow handle, once the gallery has drawn it. */
function adjustHandle(app: ReturnType<typeof mountApp>): Promise<Element> {
  return vi.waitFor(() => {
    flushSync()
    const found = app.viewport.querySelector('.shape-adjust-handle')
    expect(found).not.toBeNull()
    return found!
  })
}

describe('basic shapes tool', { timeout: 30_000 }, () => {
  it('the flyout lists the gallery groups and shapes, and picking a shape chooses the shape tool', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    expect(app.editor.tool.active).toBe('shape')
    expect(app.editor.tool.shapeId).toBe('star-5')
    // the flyout closed; reopened, it shows the groups and marks the picked shape
    expect(document.querySelector('.shapes-flyout')).toBeNull()
    app.view.getByRole('button', { name: 'Basic shapes' }).click()
    flushSync()
    const labels = [...document.querySelectorAll('.shapes-flyout-group')].map((g) => g.textContent)
    expect(labels).toEqual(expect.arrayContaining(['Rectangles', 'Stars and banners', 'Flowchart']))
    expect(
      document.querySelector('.shapes-flyout [data-shape="star-5"]')!.getAttribute('aria-pressed'),
    ).toBe('true')
    // Escape closes it
    fireEvent.keyDown(document.querySelector('.shapes-flyout')!, { key: 'Escape' })
    flushSync()
    expect(document.querySelector('.shapes-flyout')).toBeNull()
  })

  it("the flyout's shape and group names are the Design editor's translations", async () => {
    const app = mountApp()
    await app.editor.setLang('de')
    const de = await artboardStringsIn('de')
    expect(de('Rectangles')).not.toBe('Rectangles')
    const names = () => ({
      group: document.querySelector('.shapes-flyout-group')?.textContent,
      shape: document.querySelector('.shapes-flyout [data-shape="rect"]')?.getAttribute('title'),
    })
    document.querySelector<HTMLButtonElement>('[data-command="svg.tool.shapes"]')!.click()
    await vi.waitFor(
      () => {
        flushSync()
        expect(names()).toEqual({ group: de('Rectangles'), shape: de('Rectangle') })
      },
      { timeout: 20_000 },
    )
    // a switch of language while it is open follows live
    await app.editor.setLang('en')
    await vi.waitFor(() => {
      flushSync()
      expect(names()).toEqual({ group: 'Rectangles', shape: 'Rectangle' })
    })
    // a dictionary that cannot load: English, not the previous language's names
    await app.editor.setLang('de')
    await vi.waitFor(() => {
      flushSync()
      expect(names().group).toBe(de('Rectangles'))
    })
    offline.on = true
    await app.editor.setLang('fr').catch(() => undefined)
    await vi.waitFor(() => {
      flushSync()
      expect(names()).toEqual({ group: 'Rectangles', shape: 'Rectangle' })
    })
  })

  it('a drag draws the shape at the dragged size and shift keeps a dragged shape square', async () => {
    const app = mountApp()
    await pick(app, 'heart')
    app.drag([
      [200, 200],
      [260, 230],
      [300, 260],
    ])
    const heart = added(app) as ShapeNode
    expect(heart).toMatchObject({
      type: 'shape',
      shapeId: 'heart',
      width: 100,
      height: 60,
      transform: { x: 200, y: 200 },
    })
    expect(app.editor.tool.active).toBe('select')
    // drawn on the canvas as its path
    const drawn = app.viewport.querySelector(`[data-node-id="${heart.id}"] path`)!
    expect(drawn.getAttribute('d')).toBe(heart.d)

    await pick(app, 'heart')
    app.drag(
      [
        [200, 300],
        [300, 340],
      ],
      { shiftKey: true },
    )
    const square = added(app) as ShapeNode
    expect(square.width).toBe(square.height)
  })

  it('a click inserts the shape at the default size', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    app.click(400, 300)
    expect(added(app)).toMatchObject({
      type: 'shape',
      width: 100,
      height: 100,
      transform: { x: 350, y: 250 },
    })
  })

  it('resizing draws the outline again at the new size', async () => {
    const app = mountApp()
    await pick(app, 'rounded-rect')
    app.drag([
      [100, 100],
      [200, 200],
    ])
    const before = added(app) as ShapeNode
    // the east handle doubles the width
    const east = app.viewport.querySelector('[data-transform-handle="e"]')!
    app.drag(
      [
        [200, 150],
        [250, 150],
        [300, 150],
      ],
      {},
      east,
    )
    const after = app.project().nodes[before.id] as ShapeNode
    expect(after.width).toBeCloseTo(200)
    expect(after.height).toBeCloseTo(100)
    expect(after.transform.scaleX).toBe(1)
    expect(after.d).toBe(shapeKit.current!.shapeOutline('rounded-rect', after.width, 100).d)
    // one undo step back to the drawn shape
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[before.id]).toEqual(before)
  })

  it("a yellow handle sets the shape's adjustment", async () => {
    const app = mountApp()
    await pick(app, 'arrow-right')
    app.drag([
      [100, 100],
      [300, 200],
    ])
    const arrow = added(app) as ShapeNode
    const handle = await vi.waitFor(() => {
      flushSync()
      const found = app.viewport.querySelector('.shape-adjust-handle')
      expect(found).not.toBeNull()
      return found!
    })
    const x = Number(handle.getAttribute('x')) + Number(handle.getAttribute('width')) / 2
    const y = Number(handle.getAttribute('y')) + Number(handle.getAttribute('height')) / 2
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: x, clientY: y })
    fireEvent.pointerMove(handle, { pointerId: 1, button: 0, clientX: x - 40, clientY: y })
    fireEvent.pointerUp(handle, { pointerId: 1, button: 0, clientX: x - 40, clientY: y })
    flushSync()
    const moved = app.project().nodes[arrow.id] as ShapeNode
    expect(moved.adjust).toBeDefined()
    expect(moved.d).not.toBe(arrow.d)
    // the press did not start a move or a marquee
    expect(moved.transform).toEqual(arrow.transform)
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[arrow.id]).toEqual(arrow)
  })

  it('a press beside a yellow handle moves it without a jump, and a middle press leaves it', async () => {
    const app = mountApp()
    await pick(app, 'arrow-right')
    app.drag([
      [100, 100],
      [300, 200],
    ])
    const arrow = added(app) as ShapeNode
    await adjustHandle(app)
    // the head's handle, which moves along the arrow
    const name = 'adj2'
    const handle = app.viewport.querySelector(`.shape-adjust-handle[data-adjust="${name}"]`)!
    const target = app.viewport.querySelector(`.canvas-hit[data-adjust="${name}"]`)!
    // 8 px beside the diamond, along the arrow (inside its target, outside the diamond)
    const x = Number(handle.getAttribute('x')) + Number(handle.getAttribute('width')) / 2 + 8
    const y = Number(handle.getAttribute('y')) + Number(handle.getAttribute('height')) / 2
    fireEvent.pointerDown(target, { pointerId: 1, button: 1, clientX: x, clientY: y })
    fireEvent.pointerMove(target, { pointerId: 1, button: 1, clientX: x - 30, clientY: y })
    fireEvent.pointerUp(target, { pointerId: 1, button: 1, clientX: x - 30, clientY: y })
    flushSync()
    expect(app.project().nodes[arrow.id]).toEqual(arrow)
    // pressed 8 px off the diamond, a move of 10 px moves the diamond by 10 px; a second
    // finger on the shaft's handle meanwhile takes nothing over
    const before = [Number(handle.getAttribute('x')), Number(handle.getAttribute('y'))]
    const shaft = app.viewport.querySelector('.canvas-hit[data-adjust="adj1"]')!
    fireEvent.pointerDown(target, { pointerId: 2, button: 0, clientX: x, clientY: y })
    fireEvent.pointerDown(shaft, { pointerId: 3, button: 0, clientX: x, clientY: y })
    fireEvent.pointerMove(target, { pointerId: 2, button: 0, clientX: x - 10, clientY: y })
    fireEvent.pointerUp(shaft, { pointerId: 3, button: 0, clientX: x, clientY: y })
    fireEvent.pointerUp(target, { pointerId: 2, button: 0, clientX: x - 10, clientY: y })
    flushSync()
    const moved = app.viewport.querySelector(`.shape-adjust-handle[data-adjust="${name}"]`)!
    expect(Number(moved.getAttribute('x'))).toBeCloseTo(before[0]! - 10, 0)
    expect(Number(moved.getAttribute('y'))).toBeCloseTo(before[1]!, 0)
  })

  it('in Animate mode a yellow handle drag keeps the outline with the handle', async () => {
    const app = mountApp()
    await pick(app, 'arrow-right')
    app.drag([
      [100, 100],
      [300, 200],
    ])
    const arrow = added(app) as ShapeNode
    enterMode(app.editor, 'animate')
    flushSync()
    const handle = await adjustHandle(app)
    const x = Number(handle.getAttribute('x')) + Number(handle.getAttribute('width')) / 2
    const y = Number(handle.getAttribute('y')) + Number(handle.getAttribute('height')) / 2
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: x, clientY: y })
    fireEvent.pointerMove(handle, { pointerId: 1, button: 0, clientX: x, clientY: y + 10 })
    fireEvent.pointerMove(handle, { pointerId: 1, button: 0, clientX: x, clientY: y + 25 })
    fireEvent.pointerUp(handle, { pointerId: 1, button: 0, clientX: x, clientY: y + 25 })
    flushSync()
    const moved = app.project().nodes[arrow.id] as ShapeNode
    // the outline is the last adjustment's, and no path morph key was made
    expect(moved.d).toBe(
      shapeKit.current!.shapeOutline('arrow-right', moved.width, moved.height, moved.adjust).d,
    )
    expect(moved.d).not.toBe(arrow.d)
    expect(app.project().tracks.filter((track) => track.nodeId === arrow.id)).toEqual([])
  })

  it('a shape in a locked or hidden group shows no yellow handles', async () => {
    const app = mountApp()
    await pick(app, 'arrow-right')
    app.drag([
      [100, 100],
      [300, 200],
    ])
    const arrow = added(app) as ShapeNode
    await adjustHandle(app)
    for (const flags of [{ locked: true }, { visible: false }]) {
      const group = createGroup({ id: 'g', children: [arrow.id], ...flags })
      app.editor.document.replaceProject(
        { ...app.project(), nodes: { ...app.project().nodes, g: group }, rootIds: ['g'] },
        true,
      )
      app.editor.selection.select([arrow.id])
      flushSync()
      expect(app.viewport.querySelector('.shape-adjust-handle')).toBeNull()
    }
  })

  it('the width in Properties draws the outline again, as the handles do', async () => {
    const app = mountApp()
    await pick(app, 'rounded-rect')
    app.drag([
      [100, 100],
      [200, 200],
    ])
    const before = added(app) as ShapeNode
    await adjustHandle(app).catch(() => null)
    const width = app.view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '200'
    fireEvent.input(width)
    // a number field commits when it is left (svg-editor.md, number fields)
    fireEvent.blur(width)
    flushSync()
    const after = app.project().nodes[before.id] as ShapeNode
    expect(after).toMatchObject({ width: 200, height: 100 })
    expect(after.transform).toMatchObject({ scaleX: 1, x: 100, y: 100 })
    expect(after.d).toBe(shapeKit.current!.shapeOutline('rounded-rect', 200, 100).d)
  })

  it('W in Properties on a scaled shape stores the size with scale 1, as the handles do', async () => {
    const app = mountApp()
    await pick(app, 'rounded-rect')
    app.drag([
      [100, 100],
      [200, 200],
    ])
    const drawn = added(app) as ShapeNode
    app.editor.document.execute(
      SetNodePropsCommand([drawn.id], forAll({ transform: { ...drawn.transform, scaleX: 2 } })),
    )
    flushSync()
    const width = app.view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    expect(width.value).toBe('200')
    fireEvent.focus(width)
    width.value = '300'
    fireEvent.input(width)
    fireEvent.blur(width)
    flushSync()
    const after = app.project().nodes[drawn.id] as ShapeNode
    expect(after.width).toBeCloseTo(300)
    expect(after.transform.scaleX).toBe(1)
    expect(after.d).toBe(shapeKit.current!.shapeOutline('rounded-rect', after.width, 100).d)
  })

  it('W in Properties with a zero scale on the other axis sets the shown width', async () => {
    const app = mountApp()
    await pick(app, 'rounded-rect')
    app.drag([
      [100, 100],
      [200, 200],
    ])
    const drawn = added(app) as ShapeNode
    app.editor.document.execute(
      SetNodePropsCommand(
        [drawn.id],
        forAll({ transform: { ...drawn.transform, scaleX: 2, scaleY: 0 } }),
      ),
    )
    flushSync()
    const width = app.view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '300'
    fireEvent.input(width)
    fireEvent.blur(width)
    flushSync()
    const after = app.project().nodes[drawn.id] as ShapeNode
    expect(after.width * Math.abs(after.transform.scaleX)).toBeCloseTo(300)
    expect(after.transform.scaleX).toBe(1)
  })

  it('a resize past MAX_SHAPE_SIZE stops there, its fixed edge in place', async () => {
    const kit = await loadShapeKit()
    const wide = kit.newShapeNode('rect', { x: 0, y: 100, width: MAX_SHAPE_SIZE, height: 100 })
    const app = mountApp([wide as never])
    app.editor.selection.select([wide.id])
    flushSync()
    const left = (node: ShapeNode) =>
      applyMatrix(matrixForTransform(node.transform), { x: 0, y: 0 }).x
    const east = app.viewport.querySelector('[data-transform-handle="e"]')!
    app.drag(
      [
        [MAX_SHAPE_SIZE, 150],
        [MAX_SHAPE_SIZE + 50, 150],
        [MAX_SHAPE_SIZE + 100, 150],
      ],
      {},
      east,
    )
    const after = app.project().nodes[wide.id] as ShapeNode
    expect(after.width * Math.abs(after.transform.scaleX)).toBeCloseTo(MAX_SHAPE_SIZE)
    expect(left(after)).toBeCloseTo(left(wide))
  })

  it('a proportional resize clamps one factor for both axes', async () => {
    const kit = await loadShapeKit()
    const big = kit.newShapeNode('rect', { x: 0, y: 0, width: 8e6, height: 4e6 })
    const app = mountApp([big as never])
    app.editor.selection.select([big.id])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    app.drag(
      [
        [8e6, 4e6],
        [12e6, 6e6],
        [16e6, 8e6],
      ],
      { shiftKey: true, ctrlKey: true },
      corner,
    )
    const after = app.project().nodes[big.id] as ShapeNode
    // 2× asked, 1.25× possible: the aspect stays and the top left corner with it
    expect(after.width * Math.abs(after.transform.scaleX)).toBeCloseTo(MAX_SHAPE_SIZE)
    expect(after.height * Math.abs(after.transform.scaleY)).toBeCloseTo(5e6)
    const corner0 = applyMatrix(matrixForTransform(after.transform), { x: 0, y: 0 })
    expect(corner0.x).toBeCloseTo(0)
    expect(corner0.y).toBeCloseTo(0)
  })

  it('a Shift resize of several layers takes one factor they all allow', async () => {
    const kit = await loadShapeKit()
    const square = kit.newShapeNode('rect', { x: 0, y: 0, width: 100, height: 100 })
    const thin = kit.newShapeNode('rect', { x: 120, y: 0, width: 1, height: 100 })
    const app = mountApp([square as never, thin as never])
    app.editor.selection.select([square.id, thin.id])
    flushSync()
    const shown = (id: string) => {
      const node = app.project().nodes[id] as ShapeNode
      const box = [
        applyMatrix(matrixForTransform(node.transform), { x: 0, y: 0 }),
        applyMatrix(matrixForTransform(node.transform), { x: node.width, y: node.height }),
      ]
      return { x: box[0]!.x, y: box[0]!.y, right: box[1]!.x, bottom: box[1]!.y }
    }
    const corner = () => app.viewport.querySelector('[data-transform-handle="se"]')!
    // half size: the 1 px layer allows no less, so neither layer changes
    app.drag(
      [
        [121, 100],
        [90, 75],
        [60.5, 50],
      ],
      { shiftKey: true, ctrlKey: true },
      corner(),
    )
    expect(shown(square.id)).toMatchObject({ x: 0, y: 0, right: 100, bottom: 100 })
    expect(shown(thin.id).x).toBeCloseTo(120)
    expect(shown(thin.id).right).toBeCloseTo(121)
    // double size: both take the same factor about the fixed corner
    app.drag(
      [
        [121, 100],
        [180, 150],
        [242, 200],
      ],
      { shiftKey: true, ctrlKey: true },
      corner(),
    )
    expect(shown(square.id).right).toBeCloseTo(200)
    expect(shown(square.id).bottom).toBeCloseTo(200)
    expect(shown(thin.id).x).toBeCloseTo(240)
    expect(shown(thin.id).right).toBeCloseTo(242)
  })

  it('a Shift resize no factor fits changes nothing', async () => {
    const kit = await loadShapeKit()
    const made = kit.newShapeNode('rect', { x: 0, y: 0, width: MAX_SHAPE_SIZE, height: 1 })
    // shown 10,000,000 × 0.5: the width allows no factor above 1, the height none below 2
    const long = { ...made, transform: { ...made.transform, scaleY: 0.5 } }
    const app = mountApp([long as never])
    app.editor.selection.select([long.id])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    app.drag(
      [
        [MAX_SHAPE_SIZE, 0.5],
        [1.5 * MAX_SHAPE_SIZE, 0.75],
        [2 * MAX_SHAPE_SIZE, 1],
      ],
      { shiftKey: true, ctrlKey: true },
      corner,
    )
    expect(app.project().nodes[long.id]).toEqual(long)
  })

  it('a resize holds the last size every shape allowed', async () => {
    const kit = await loadShapeKit()
    const made = kit.newShapeNode('rect', { x: 0, y: 0, width: MAX_SHAPE_SIZE, height: 1 })
    const long = { ...made, transform: { ...made.transform, scaleY: 0.5 } }
    const app = mountApp([long as never])
    app.editor.selection.select([long.id])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    const at = (x: number, y: number, shiftKey: boolean) =>
      fireEvent.pointerMove(app.viewport, {
        pointerId: 1,
        clientX: x,
        clientY: y,
        shiftKey,
        ctrlKey: true,
      })
    fireEvent.pointerDown(corner, {
      pointerId: 1,
      button: 0,
      clientX: MAX_SHAPE_SIZE,
      clientY: 0.5,
      ctrlKey: true,
    })
    // without Shift: half the width, twice the height (5,000,000 × 1)
    at(MAX_SHAPE_SIZE / 2, 1, false)
    flushSync()
    const shown = () => {
      const node = app.project().nodes[long.id] as ShapeNode
      return {
        width: node.width * Math.abs(node.transform.scaleX),
        height: node.height * Math.abs(node.transform.scaleY),
      }
    }
    expect(shown().width).toBeCloseTo(MAX_SHAPE_SIZE / 2)
    expect(shown().height).toBeCloseTo(1)
    // with Shift no single factor fits both sides: the gesture holds that size
    at(MAX_SHAPE_SIZE * 1.5, 1.5, true)
    flushSync()
    expect(shown().width).toBeCloseTo(MAX_SHAPE_SIZE / 2)
    expect(shown().height).toBeCloseTo(1)
    fireEvent.pointerUp(app.viewport, { pointerId: 1, clientX: MAX_SHAPE_SIZE * 1.5, clientY: 1.5 })
    flushSync()
  })

  it('a shape inside a selected group does not limit the resize', async () => {
    const kit = await loadShapeKit()
    const thin = kit.newShapeNode('rect', { x: 0, y: 0, width: 1, height: 100 })
    const group = createGroup({
      id: 'g',
      children: [thin.id],
      transform: { scaleX: 2, scaleY: 2 } as never,
    })
    const app = mountApp([thin as never])
    app.editor.document.replaceProject(
      { ...app.project(), nodes: { ...app.project().nodes, g: group }, rootIds: ['g'] },
      true,
    )
    app.editor.selection.select(['g', thin.id])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    // the group alone takes the gesture: half size is its scale 1, the child untouched
    app.drag(
      [
        [2, 200],
        [1.5, 150],
        [1, 100],
      ],
      { shiftKey: true, ctrlKey: true },
      corner,
    )
    expect(app.project().nodes.g!.transform.scaleX).toBeCloseTo(1)
    expect(app.project().nodes.g!.transform.scaleY).toBeCloseTo(1)
    expect(app.project().nodes[thin.id]).toEqual(thin)
  })

  it('before the gallery loads a shape does not limit the resize', async () => {
    const kit = await loadShapeKit()
    const thin = kit.newShapeNode('rect', { x: 0, y: 0, width: 1, height: 100 })
    const app = mountApp([thin as never, rect('plain', { x: 20, y: 0 })])
    app.editor.selection.select([thin.id, 'plain'])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    const loaded = shapeKit.current
    // a file just opened: the gallery is not here yet, so a resize stretches every layer
    shapeKit.current = null
    try {
      // the selection is 0 to 60 × 0 to 100; half size about its top left corner
      app.drag(
        [
          [60, 100],
          [45, 75],
          [30, 50],
        ],
        { shiftKey: true, ctrlKey: true },
        corner,
      )
      expect(app.project().nodes[thin.id]!.transform.scaleX).toBeCloseTo(0.5)
      expect(app.project().nodes.plain!.transform.scaleX).toBeCloseTo(0.5)
    } finally {
      shapeKit.current = loaded
    }
  })

  it('a shape the gallery does not list does not limit the resize', async () => {
    const kit = await loadShapeKit()
    // an id from another build: the outline is kept and the layer resized by its transform
    const unlisted = {
      ...kit.newShapeNode('rect', { x: 0, y: 0, width: 1, height: 100 }),
      shapeId: 'unlisted',
    }
    const app = mountApp([unlisted as never, rect('plain', { x: 20, y: 0 })])
    app.editor.selection.select([unlisted.id, 'plain'])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    app.drag(
      [
        [60, 100],
        [45, 75],
        [30, 50],
      ],
      { shiftKey: true, ctrlKey: true },
      corner,
    )
    const after = app.project().nodes[unlisted.id] as ShapeNode
    expect(after.transform.scaleX).toBeCloseTo(0.5)
    expect(after.d).toBe(unlisted.d)
    expect(app.project().nodes.plain!.transform.scaleX).toBeCloseTo(0.5)
  })

  it('a hidden preset limits the resize as the bake draws it again', async () => {
    const kit = await loadShapeKit()
    // not in the flyout, yet a gallery id the bake draws again (Codex r8)
    const funnel = kit.newShapeNode('prst:funnel', { x: 0, y: 0, width: 1, height: 100 })
    expect(kit.bakesOnResize(funnel)).toBe(true)
    const app = mountApp([funnel as never, rect('plain', { x: 20, y: 0 })])
    app.editor.selection.select([funnel.id, 'plain'])
    flushSync()
    const corner = () => app.viewport.querySelector('[data-transform-handle="se"]')!
    // half size would draw it below 1 px: the gesture holds, as for any shape it bakes
    app.drag(
      [
        [60, 100],
        [45, 75],
        [30, 50],
      ],
      { shiftKey: true, ctrlKey: true },
      corner(),
    )
    expect(app.project().nodes[funnel.id]).toEqual(funnel)
    expect(app.project().nodes.plain!.transform.scaleX).toBeCloseTo(1)
    // double size: its outline is drawn again at 2 × 200
    app.drag(
      [
        [60, 100],
        [90, 150],
        // twice the box from its fixed corner, (-0.02, -1.32) for the funnel's curves
        [120.02, 201.32],
      ],
      { shiftKey: true, ctrlKey: true },
      corner(),
    )
    const after = app.project().nodes[funnel.id] as ShapeNode
    expect(after.width).toBeCloseTo(2)
    expect(after.height).toBeCloseTo(200)
    expect(after.transform.scaleX).toBe(1)
    expect(after.d).toBe(kit.shapeOutline('prst:funnel', after.width, after.height).d)
  })

  it('a resize at the 1 px floor keeps the fixed edge', async () => {
    const kit = await loadShapeKit()
    const thin = kit.newShapeNode('rect', { x: 100, y: 100, width: 1, height: 100 })
    const app = mountApp([thin as never])
    app.editor.selection.select([thin.id])
    flushSync()
    const left = (node: ShapeNode) =>
      applyMatrix(matrixForTransform(node.transform), { x: 0, y: 0 }).x
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    app.drag(
      [
        [101, 200],
        [100.75, 200],
        [100.5, 200],
      ],
      { ctrlKey: true },
      corner,
    )
    const after = app.project().nodes[thin.id] as ShapeNode
    expect(after.width * Math.abs(after.transform.scaleX)).toBeCloseTo(1)
    expect(left(after)).toBeCloseTo(left(thin))
  })

  it('a resize looks shapes up by own id: a rectangle named constructor keeps its geometry', async () => {
    await loadShapeKit()
    const app = mountApp([rect('constructor', { x: 100, y: 100 })])
    app.editor.selection.select(['constructor'])
    flushSync()
    const corner = app.viewport.querySelector('[data-transform-handle="se"]')!
    app.drag(
      [
        [140, 120],
        [160, 130],
        [180, 140],
      ],
      {},
      corner,
    )
    const after = app.project().nodes['constructor'] as unknown as SceneNode
    expect(after.type).toBe('rect')
    // a single rectangle resizes in its own geometry, never scaled (Shape handles)
    expect(after).toMatchObject({ width: 80, height: 40 })
    expect(after.transform.scaleX).toBeCloseTo(1)
  })

  it('Escape on the button closes the flyout it opened', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    const button = app.view.getByRole('button', { name: 'Basic shapes' })
    button.click()
    flushSync()
    expect(document.querySelector('.shapes-flyout')).not.toBeNull()
    fireEvent.keyDown(button, { key: 'Escape' })
    flushSync()
    expect(document.querySelector('.shapes-flyout')).toBeNull()
  })

  it('convert to path keeps the outline and drops the parameters', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    app.click(400, 300)
    const star = added(app) as ShapeNode
    app.menu('Edit', 'Convert to Path')
    const path = app.project().nodes[star.id]!
    expect(path.type).toBe('path')
    expect(path.type === 'path' && path.d).toBe(star.d)
    expect(path).not.toHaveProperty('shapeId')
    expect(path.transform).toEqual(star.transform)
  })
})
