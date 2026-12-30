// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { beforeEach, describe, expect, it } from 'vitest'
import { editor, findElement, FIT_TIGHT_MARGIN } from './editorStore.svelte'
import { createDocument, createShape, createText } from '../utils/factory'
import type { GroupElement, ShapeElement, TextElement } from '../types'
import { styleText } from '../components/toolbar/textStyle'

const store = () => editor

beforeEach(() => {
  store().loadDoc(createDocument({ width: 1000, height: 800 }))
})

describe('gestures and undo', () => {
  it('undo during Edit Points closes its gesture, so later edits are undo steps', () => {
    const a = createShape({ shapeId: 'ellipse' })
    store().addElements([a])
    store().startEditPoints(a.id)
    store().moveShapeVertex(a.id, 0, 50, 10)
    store().undo()
    expect(store().pointsId).toBeNull()
    const steps = store().past.length
    const b = createShape({})
    store().addElements([b])
    store().updateElements([b.id], { x: 42 })
    expect(store().past.length - steps).toBe(2)
    store().undo()
    expect((findElement(store().doc.pages[0], b.id) as ShapeElement).x).not.toBe(42)
  })

  it('undo during Edit Points or Crop takes back only what was changed there', () => {
    const a = createShape({ shapeId: 'ellipse' })
    store().addElements([a])
    const before = store().doc
    store().startEditPoints(a.id)
    store().moveShapeVertex(a.id, 0, 50, 10)
    const moved = store().doc
    // nothing was undone since: the change has nothing to redo
    store().redo()
    expect(store().doc).toBe(moved)
    store().undo()
    expect(store().doc).toBe(before)
    store().redo()
    expect(store().doc).toBe(moved)
    store().undo()
    store().startCrop(a.id)
    store().updateElements([a.id], { x: 5 })
    store().undo()
    expect(store().croppingId).toBeNull()
    expect(store().doc).toBe(before)
    // a crop that changed nothing leaves Undo to the step before it
    store().startCrop(a.id)
    store().undo()
    expect(findElement(store().doc.pages[0], a.id)).toBeUndefined()
  })
})

describe('fit', () => {
  it('the canvas is fitted until a zoom or pan moves it', () => {
    store().viewportSize = { width: 1200, height: 900 }
    store().fit('page')
    expect(store().isFitted()).toBe(true)
    // the viewport shrinks (a side panel opens): fitting again keeps it fitted
    store().viewportSize = { width: 800, height: 900 }
    store().fit('page')
    expect(store().isFitted()).toBe(true)
    expect(store().zoom * 1000).toBeLessThanOrEqual(800)
    store().zoomBy(1.5)
    expect(store().isFitted()).toBe(false)
    store().fit('page')
    store().pan = { x: store().pan.x, y: store().pan.y - 40 }
    expect(store().isFitted()).toBe(false)
  })

  it('at 100 % the page sits on whole device pixels, as sharp as its export', () => {
    // an odd canvas height (a 45 px bar) centres the page half a pixel off
    store().viewportSize = { width: 1281, height: 675 }
    store().fit('page')
    const { zoom, pan } = store()
    store().zoomTo(1)
    expect(store().zoom).toBe(1)
    // the point under the centre stays within half a pixel
    expect(store().pan.x).toBeCloseTo(1281 / 2 - (1281 / 2 - pan.x) / zoom, -0.3)
    expect(store().pan.y).toBeCloseTo(675 / 2 - (675 / 2 - pan.y) / zoom, -0.3)
    expect(Number.isInteger(store().pan.x)).toBe(true)
    expect(Number.isInteger(store().pan.y)).toBe(true)
  })

  it('a fit asked before the canvas has a size waits for it', () => {
    // a restored tab mounts hidden: the canvas measures 0 × 0
    store().viewportSize = { width: 0, height: 0 }
    store().fit('width')
    expect(store().isFitted()).toBe(true)
    expect(store().fitMode).toBe('width')
    // the canvas shows: the resize fits with the pending kind of fit
    store().viewportSize = { width: 1112, height: 600 }
    if (store().isFitted()) store().fit(store().fitMode)
    expect(store().zoom).toBeCloseTo(1)
    expect(store().pan).toEqual({ x: 56, y: 56 })
    expect(store().isFitted()).toBe(true)
    // a zoom before the canvas has a size drops the pending fit
    store().viewportSize = { width: 0, height: 0 }
    store().fit('page')
    store().zoomTo(2)
    expect(store().isFitted()).toBe(false)
  })

  it('fit width & height shows a long page whole, a slide and a design alike', () => {
    // a long page in a wide, short canvas: all of it, the tight margin along its height
    for (const kind of ['deck', 'design'] as const) {
      store().loadDoc({ ...createDocument({ width: 1000, height: 3000 }), kind })
      store().viewportSize = { width: 1112, height: 600 }
      store().fit('page')
      expect(store().zoom).toBeCloseTo((600 - 2 * 19) / 3000)
      expect(store().fitMode).toBe('page')
      expect(store().pan.x).toBeCloseTo((1112 - 1000 * store().zoom) / 2)
      expect(store().pan.y).toBeCloseTo(19)
    }
  })

  it('fit width & height keeps a third of the margin along the limiting axis', () => {
    // a wide canvas: the slide's height limits, so the top and bottom margin is tight
    store().loadDoc(createDocument({ width: 1600, height: 900 }))
    store().viewportSize = { width: 2000, height: 700 }
    store().fit('page')
    expect(FIT_TIGHT_MARGIN).toBe(19)
    expect(store().pan.y).toBeCloseTo(19)
    expect(store().pan.x).toBeGreaterThan(56)
    // a tall canvas: the width limits, so the left and right margin is tight
    store().viewportSize = { width: 700, height: 2000 }
    store().fit('page')
    expect(store().pan.x).toBeCloseTo(19)
    expect(store().pan.y).toBeGreaterThan(56)
    // a canvas of nearly the page's shape: the full margin across binds first
    store().viewportSize = { width: 1712, height: 1000 }
    store().fit('page')
    expect(store().zoom).toBeCloseTo(1)
    expect(store().pan).toEqual({ x: 56, y: 50 })
  })

  it('another slide keeps the deck zoom: a fit stays a fit, else centred or from the top left', () => {
    const deck = createDocument({ width: 1600, height: 900 })
    deck.kind = 'deck'
    store().loadDoc(deck)
    store().addPage()
    store().viewportSize = { width: 1200, height: 800 }
    store().fit('page')
    const fitted = store().zoom
    store().setPageIndex(0)
    store().showPage()
    expect(store().zoom).toBe(fitted)
    expect(store().isFitted()).toBe(true)
    // zoomed out and panned: the zoom stays, the next slide is centred (no pan memory)
    store().zoomTo(0.4)
    store().pan = { x: 3, y: 4 }
    store().setPageIndex(1)
    store().showPage()
    expect(store().zoom).toBe(0.4)
    expect(store().pan).toEqual({ x: (1200 - 640) / 2, y: (800 - 360) / 2 })
    // zoomed in past the canvas: the next slide shows from its top left
    store().zoomTo(2)
    store().setPageIndex(0)
    store().showPage()
    expect(store().zoom).toBe(2)
    expect(store().pan).toEqual({ x: 56, y: 56 })
  })

  it('fit width fills the canvas width from the top of the page', () => {
    store().loadDoc(createDocument({ width: 1000, height: 3000 }))
    store().viewportSize = { width: 1112, height: 600 }
    store().fit('width')
    // 1112 - 2 × 56 = 1000: the page's width at 100 %
    expect(store().zoom).toBeCloseTo(1)
    expect(store().pan).toEqual({ x: 56, y: 56 })
    // a wide page: the width still fills, though the height would fit more
    store().loadDoc(createDocument({ width: 2000, height: 200 }))
    store().fit('width')
    expect(store().zoom).toBeCloseTo(0.5)
    expect(store().pan.y).toBe(56)
    // a preview width fits that width instead of the document's
    store().fit('width', { width: 500, height: 800 })
    expect(store().zoom).toBeCloseTo(2)
  })

  it('a video frame is fitted with the preview stage margin, so Play does not resize it', () => {
    store().loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
    store().viewportSize = { width: 1072, height: 308 }
    store().fit('page')
    // 24 px on each side, as the preview stage draws it: (308 - 48) / 1080
    expect(store().zoom).toBeCloseTo(260 / 1080)
    // a design keeps the page fit's margins: the tight one along the height that limits it
    store().loadDoc(createDocument({ width: 1920, height: 1080 }))
    store().fit('page')
    expect(store().zoom).toBeCloseTo((308 - 2 * FIT_TIGHT_MARGIN) / 1080)
  })

  it('fit page keeps the whole page in view', () => {
    store().loadDoc(createDocument({ width: 1000, height: 800 }))
    store().viewportSize = { width: 1712, height: 1112 }
    store().fit('page')
    // the height binds and keeps the tight margin: 1112 - 2 × 19 = 1074 for 800 px
    expect(store().zoom).toBeCloseTo(1074 / 800)
    expect(store().pan.x).toBeCloseTo((1712 - 1000 * store().zoom) / 2)
    expect(store().pan.y).toBeCloseTo(19)
    expect(store().isFitted()).toBe(true)
    // a long page: Fit width & height shows all of it
    store().loadDoc(createDocument({ width: 1000, height: 4000 }))
    store().fit('page')
    expect(store().zoom).toBeCloseTo(1074 / 4000)
    // a video in a wide, short canvas (its frame above the timeline) shows all of it
    store().loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
    store().viewportSize = { width: 1072, height: 352 }
    store().fit('page')
    // with the preview stage's 24 px margin
    expect(store().zoom).toBeCloseTo((352 - 48) / 1080)
    // a deck and a design show the whole page, with the tight margin along the limiting height
    for (const kind of ['deck', 'design'] as const) {
      store().loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind })
      store().viewportSize = { width: 1072, height: 352 }
      store().fit('page')
      expect(store().zoom).toBeCloseTo((352 - 2 * FIT_TIGHT_MARGIN) / 1080)
    }
    // the slider and the percentage zoom to a value, clamped to the editor's range
    store().zoomTo(1.5)
    expect(store().zoom).toBe(1.5)
    store().zoomTo(50)
    expect(store().zoom).toBe(5)
  })
})

describe('no-op commands', () => {
  it('a command that changes nothing makes no undo step and leaves the deck saved', () => {
    const id = store().addSection('A')
    store().markSaved()
    const steps = store().past.length
    store().renameSection(id, '   ')
    store().moveSection(id, -1)
    expect(store().past.length).toBe(steps)
    expect(store().dirty).toBe(false)
    store().renameSection(id, 'B')
    expect(store().past.length).toBe(steps + 1)
    expect(store().dirty).toBe(true)
  })

  it('a mutation that returns a value still changes the document in one undo step', () => {
    const steps = store().past.length
    let name = ''
    store().mapDocument((doc) => (name = doc.pages[0]!.id))
    store().mapDocument((doc) => (doc.pages[0]!.name = 'Renamed'))
    expect(name).toBe(store().doc.pages[0]!.id)
    expect(store().doc.pages[0]!.name).toBe('Renamed')
    expect(store().past.length).toBe(steps + 1)
  })
})

describe('elements & history', () => {
  it('adds elements and selects them', () => {
    const el = createShape({})
    store().addElements([el])
    expect(store().doc.pages[0].elements).toHaveLength(1)
    expect(store().selection).toEqual([el.id])
  })

  it('undo/redo restores documents exactly', () => {
    const el = createShape({ x: 10 })
    store().addElements([el])
    const afterAdd = store().doc
    store().updateElements([el.id], { x: 99 })
    expect((findElement(store().doc.pages[0], el.id) as ShapeElement).x).toBe(99)

    store().undo()
    expect(store().doc).toBe(afterAdd)
    store().undo()
    expect(store().doc.pages[0].elements).toHaveLength(0)
    store().redo()
    store().redo()
    expect((findElement(store().doc.pages[0], el.id) as ShapeElement).x).toBe(99)
  })

  it('a gesture collapses many updates into one undo step', () => {
    const el = createShape({ x: 0 })
    store().addElements([el])
    store().beginGesture()
    for (let i = 1; i <= 25; i++) {
      store().updateElements([el.id], { x: i * 4 })
    }
    store().endGesture()
    expect((findElement(store().doc.pages[0], el.id) as ShapeElement).x).toBe(100)
    store().undo()
    expect((findElement(store().doc.pages[0], el.id) as ShapeElement).x).toBe(0)
  })

  it('noHistory updates leave the past untouched', () => {
    const el = createText({})
    store().addElements([el])
    const pastLen = store().past.length
    store().updateElements([el.id], { height: 222 }, { noHistory: true })
    expect(store().past).toHaveLength(pastLen)
    expect((findElement(store().doc.pages[0], el.id) as TextElement).height).toBe(222)
  })

  it('what the canvas measures is no edit: Undo stays off and the document saved, an open box too', () => {
    const el = createText({ id: 'title' })
    for (const kind of ['deck', 'design'] as const) {
      const doc = createDocument({ width: 1000, height: 800 })
      store().loadDoc({ ...doc, kind, pages: [{ ...doc.pages[0]!, elements: [el] }] })
      const { updatedAt } = store().doc
      const measured = (height: number) => {
        store().updateElements(['title'], { height }, { noHistory: true })
        expect(store().canUndo).toBe(false)
        expect(store().unsaved).toBe(false)
        expect(store().doc.updatedAt).toBe(updatedAt)
      }
      measured(222)
      store().startTextEdit('title')
      measured(333)
      store().stopTextEdit()
      expect(store().canUndo).toBe(false)
      expect(store().unsaved).toBe(false)
    }
  })

  it('delete prunes the selection', () => {
    const a = createShape({})
    const b = createShape({})
    store().addElements([a, b])
    store().select([a.id, b.id])
    store().deleteElements([a.id])
    expect(store().selection).toEqual([b.id])
    expect(store().doc.pages[0].elements).toHaveLength(1)
  })
})

describe('grouping', () => {
  it('grouping stops where a group would nest deeper than a design file holds', () => {
    // 64 groups deep around a shape, the deepest a .glad file opens
    let deep: ShapeElement | GroupElement = createShape({ x: 0, y: 0, width: 10, height: 10 })
    for (let i = 0; i < 64; i++)
      deep = {
        ...deep,
        id: `g${i}`,
        type: 'group',
        rotation: 0,
        opacity: 1,
        children: [deep],
      } as GroupElement
    const other = createShape({ x: 50, y: 50, width: 10, height: 10 })
    store().addElements([deep, other])
    store().select([deep.id, other.id])
    store().groupSelection()
    expect(store().doc.pages[0].elements.map((e) => e.id)).toEqual([deep.id, other.id])
  })

  it('Honeycomb arranges the selection in reading order as one hive, in one undo step', () => {
    const c = createShape({ x: 0, y: 300, width: 80, height: 80 })
    const a = createShape({ x: 0, y: 10, width: 80, height: 80 })
    const b = createShape({ x: 200, y: 0, width: 80, height: 80 })
    store().addElements([c, a, b])
    store().select([c.id, a.id, b.id])
    store().honeycombSelection()
    const hive = store().doc.pages[0].elements[0] as GroupElement
    expect(store().doc.pages[0].elements).toHaveLength(1)
    expect(hive.honeycomb).toEqual({ columns: 2, gap: 8 })
    expect(hive.children.map((e) => e.id)).toEqual([a.id, b.id, c.id])
    expect(store().selection).toEqual([hive.id])
    store().undo()
    expect(store().doc.pages[0].elements.map((e) => e.id)).toEqual([c.id, a.id, b.id])
  })

  it('Honeycomb takes two elements', () => {
    const a = createShape({ x: 0, y: 0, width: 80, height: 80 })
    const b = createShape({ x: 200, y: 0, width: 80, height: 80 })
    store().addElements([a, b])
    store().select([a.id, b.id])
    store().honeycombSelection()
    const hive = store().doc.pages[0].elements[0] as GroupElement
    expect(hive.honeycomb).toEqual({ columns: 2, gap: 8 })
    expect(store().selection).toEqual([hive.id])
  })

  it('group keeps page-space positions, ungroup restores them', () => {
    const a = createShape({ x: 100, y: 100, width: 50, height: 50 })
    const b = createShape({ x: 300, y: 200, width: 80, height: 40 })
    store().addElements([a, b])
    store().select([a.id, b.id])
    store().groupSelection()

    const page = store().doc.pages[0]
    expect(page.elements).toHaveLength(1)
    const group = page.elements[0] as GroupElement
    expect(group.type).toBe('group')
    expect(group.x).toBe(100)
    expect(group.y).toBe(100)
    expect(group.width).toBe(280)
    expect(group.height).toBe(140)
    // children are relative
    const childA = group.children.find((c) => c.id === a.id)!
    expect(childA.x).toBe(0)
    expect(childA.y).toBe(0)

    store().ungroupSelection()
    const after = store().doc.pages[0]
    expect(after.elements).toHaveLength(2)
    const restoredB = findElement(after, b.id)!
    expect(restoredB.x).toBe(300)
    expect(restoredB.y).toBe(200)
  })

  it('ungrouping a rotated group preserves child page positions', () => {
    const a = createShape({ x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ x: 200, y: 0, width: 100, height: 100 })
    store().addElements([a, b])
    store().select([a.id, b.id])
    store().groupSelection()
    const gid = store().selection[0]
    store().updateElements([gid], { rotation: 90 })
    store().ungroupSelection()

    const after = store().doc.pages[0]
    const ra = findElement(after, a.id)!
    // group center = (150,50); a's center (50,50) rotates 90° → (150,-50)
    expect(ra.x + ra.width / 2).toBeCloseTo(150)
    expect(ra.y + ra.height / 2).toBeCloseTo(-50)
    expect(ra.rotation).toBeCloseTo(90)
  })
})

describe('roles (template-semantics.md)', () => {
  it('copy, paste, duplicate, group and ungroup keep roles', () => {
    const title = createText({ text: 'Title', role: 'title' })
    const name = createText({ x: 0, y: 200, text: 'Ada', role: 'name' })
    const frame = createShape({ x: 300, y: 200 })
    store().addElements([title, name, frame])
    store().select([title.id])
    store().copySelection()
    store().paste()
    const pasted = findElement(store().doc.pages[0], store().selection[0])!
    expect(pasted.id).not.toBe(title.id)
    expect(pasted.role).toBe('title')
    store().duplicateSelection()
    expect(findElement(store().doc.pages[0], store().selection[0])!.role).toBe('title')

    // a new group has no role; its members keep theirs
    store().select([name.id, frame.id])
    store().groupSelection()
    const gid = store().selection[0]
    const group = findElement(store().doc.pages[0], gid) as GroupElement
    expect(group.role).toBeUndefined()
    expect(group.children.map((c) => c.role)).toEqual(['name', undefined])
    // ungrouping an item drops the item's role; its children keep theirs
    store().updateElements([gid], { role: 'item' })
    store().ungroupSelection()
    const page = store().doc.pages[0]
    expect(findElement(page, gid)).toBeUndefined()
    expect(findElement(page, name.id)!.role).toBe('name')
    expect(page.elements.some((e) => e.role === 'item')).toBe(false)
  })
})

describe('duplicate', () => {
  it('a duplicate of an element in a group stays in the group, beside its original', () => {
    const item = (id: string, x: number) => createShape({ id, x, y: 0, width: 100, height: 40 })
    const doc = createDocument({ width: 800, height: 600 })
    const row = (autoLayout?: object) =>
      ({
        ...createShape({ id: 'row', x: 200, y: 300, width: 400, height: 40 }),
        type: 'group',
        ...(autoLayout ? { autoLayout } : {}),
        children: [item('a', 0), item('b', 110)],
      }) as unknown as GroupElement
    for (const layout of [undefined, { direction: 'row', gap: 10 }]) {
      doc.pages[0]!.elements = [row(layout), item('top', 0)]
      editor.loadDoc(structuredClone(doc))
      editor.select(['a', 'top'])
      editor.duplicateSelection()
      const [group, ...rest] = editor.page.elements as [GroupElement, ...ShapeElement[]]
      const [first, second] = editor.selection
      expect(group.children.map((c) => c.id)).toEqual(['a', first, 'b'])
      expect(rest.map((c) => c.id)).toEqual(['top', second])
      // the row lays the copy out; elsewhere it is moved aside, as any duplicate
      expect(group.children.map((c) => c.x)).toEqual(layout ? [0, 110, 220] : [0, 16, 110])
      editor.undo()
      expect((editor.page.elements[0] as GroupElement).children).toHaveLength(2)
    }
  })

  it('a duplicate of a section of a laid-out page stands beside the section', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const section = (id: string, y: number) => createShape({ id, x: 0, y, width: 800, height: 200 })
    doc.pages[0]!.elements = [section('hero', 0), section('about', 200)]
    doc.pages[0]!.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    editor.loadDoc(doc)
    editor.select(['hero'])
    editor.duplicateSelection()
    expect(editor.page.elements.map((e) => [e.id, e.y])).toEqual([
      ['hero', 0],
      [editor.selection[0], 200],
      ['about', 400],
    ])
  })
})

describe('alignment & ordering', () => {
  it('aligns a single element to the page', () => {
    const el = createShape({ x: 10, y: 10, width: 100, height: 100 })
    store().addElements([el])
    store().alignSelection('centerH')
    store().alignSelection('bottom')
    const moved = findElement(store().doc.pages[0], el.id)!
    expect(moved.x).toBe(450)
    expect(moved.y).toBe(700)
  })

  it('distributes three elements evenly', () => {
    const a = createShape({ x: 0, y: 0, width: 100, height: 10 })
    const b = createShape({ x: 120, y: 0, width: 100, height: 10 })
    const c = createShape({ x: 500, y: 0, width: 100, height: 10 })
    store().addElements([a, b, c])
    store().select([a.id, b.id, c.id])
    store().distributeSelection('h')
    const mb = findElement(store().doc.pages[0], b.id)!
    expect(mb.x).toBeCloseTo(250)
  })

  it('reorders front/back/forward/backward', () => {
    const a = createShape({})
    const b = createShape({})
    const c = createShape({})
    store().addElements([a, b, c])
    const order = () => store().doc.pages[0].elements.map((e) => e.id)

    store().reorderElements([a.id], 'front')
    expect(order()).toEqual([b.id, c.id, a.id])
    store().reorderElements([a.id], 'back')
    expect(order()).toEqual([a.id, b.id, c.id])
    store().reorderElements([a.id], 'forward')
    expect(order()).toEqual([b.id, a.id, c.id])
    store().reorderElements([a.id], 'backward')
    expect(order()).toEqual([a.id, b.id, c.id])
  })

  // live check 2026-11-07: every element of a converted website page was refused as "inside a group"
  it('reordering in an auto layout keeps the flow order', () => {
    const out = (id: string) => createShape({ id, layout: { absolute: true } })
    const flow = (id: string) => createShape({ id })
    const group: GroupElement = {
      ...createShape({ id: 'frame', width: 400, height: 400 }),
      type: 'group',
      autoLayout: {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      children: [out('ground'), flow('a'), flow('b'), out('deco'), flow('c')],
    } as unknown as GroupElement
    group.children[2]!.responsive = { phone: { order: 9 } }
    store().addElements([group])
    const order = () =>
      (findElement(store().doc.pages[0], 'frame') as GroupElement).children.map((e) => e.id)
    // an in-flow child goes past the out-of-flow ones; its flow siblings keep their side of it
    store().reorderElements(['a'], 'front')
    expect(order()).toEqual(['ground', 'deco', 'a', 'b', 'c'])
    store().reorderElements(['b'], 'backward')
    expect(order()).toEqual(['ground', 'a', 'b', 'deco', 'c'])
    store().reorderElements(['c'], 'back')
    expect(order()).toEqual(['a', 'b', 'c', 'ground', 'deco'])
    // an out-of-flow child moves as on a free page
    store().reorderElements(['ground'], 'back')
    expect(order()).toEqual(['ground', 'a', 'b', 'c', 'deco'])
    store().reorderElements(['deco'], 'backward')
    expect(order()).toEqual(['ground', 'a', 'b', 'deco', 'c'])
    // a phone order beside the indices is kept by writing each sibling's old index
    const kids = (findElement(store().doc.pages[0], 'frame') as GroupElement).children
    expect(kids.find((e) => e.id === 'b')!.responsive?.phone?.order).toBe(9)
    expect(kids.find((e) => e.id === 'c')!.responsive?.phone?.order).toBeTypeOf('number')
    // a free group's children reorder among themselves
    const free = {
      ...group,
      id: 'free',
      autoLayout: undefined,
      children: [flow('x'), flow('y')],
    } as GroupElement
    store().addElements([free])
    store().reorderElements(['x'], 'front')
    expect(
      (findElement(store().doc.pages[0], 'free') as GroupElement).children.map((e) => e.id),
    ).toEqual(['y', 'x'])
  })

  it('setElementOrder applies an explicit order', () => {
    const a = createShape({})
    const b = createShape({})
    const c = createShape({})
    store().addElements([a, b, c])
    store().setElementOrder([c.id, a.id, b.id])
    expect(store().doc.pages[0].elements.map((e) => e.id)).toEqual([c.id, a.id, b.id])
  })

  it("setElementOrder orders a group's children", () => {
    const a = createShape({})
    const b = createShape({})
    const c = createShape({})
    const top = createShape({})
    store().addElements([a, b, c, top])
    store().select([a.id, b.id, c.id])
    store().groupSelection()
    const groupId = store().selection[0]!
    const steps = store().past.length
    store().setElementOrder([c.id, a.id, b.id], groupId)
    const group = findElement(store().doc.pages[0], groupId) as GroupElement
    expect(group.children.map((e) => e.id)).toEqual([c.id, a.id, b.id])
    // the top level is untouched, and it is one undo step
    expect(store().doc.pages[0].elements.map((e) => e.id)).toEqual([groupId, top.id])
    expect(store().past.length - steps).toBe(1)
    // a parent that is not a group changes nothing
    store().setElementOrder([b.id], top.id)
    expect(store().past.length - steps).toBe(1)
  })
})

describe('pages', () => {
  it('add/duplicate/delete/move pages', () => {
    store().addElements([createText({ text: 'hello' })])
    store().duplicatePage(0)
    expect(store().doc.pages).toHaveLength(2)
    expect(store().pageIndex).toBe(1)
    // duplicated elements get fresh ids
    const [p0, p1] = store().doc.pages
    expect(p1.elements[0].id).not.toBe(p0.elements[0].id)
    expect((p1.elements[0] as TextElement).text).toBe('hello')

    store().addPage()
    expect(store().doc.pages).toHaveLength(3)
    store().movePage(2, 0)
    expect(store().pageIndex).toBe(0)
    store().deletePage(0)
    expect(store().doc.pages).toHaveLength(2)
  })

  it('a new page inherits the current page height (long web pages)', () => {
    store().mapDocument((d) => {
      d.pages[0].height = 3000
    })
    store().addPage()
    expect(store().doc.pages[1].height).toBe(3000)
  })

  it('refuses to delete the last page', () => {
    store().deletePage(0)
    expect(store().doc.pages).toHaveLength(1)
  })
})

describe('clipboard', () => {
  it('copy/paste clones with fresh ids and an offset', () => {
    const el = createShape({ x: 50, y: 50 })
    store().addElements([el])
    store().select([el.id])
    store().copySelection()
    expect(store().paste()).toBe(true)
    const els = store().doc.pages[0].elements
    expect(els).toHaveLength(2)
    expect(els[1].id).not.toBe(el.id)
    expect(els[1].x).toBe(66)
  })
})

describe('gesture history (lazy checkpoint)', () => {
  it('a no-op gesture creates no history, preserves redo, and stays clean', () => {
    const el = createShape({ x: 0 })
    store().addElements([el])
    store().updateElements([el.id], { x: 50 })
    store().undo() // redo stack now holds the x:50 document
    expect(store().future).toHaveLength(1)

    const pastLen = store().past.length
    store().markSaved()
    store().beginGesture()
    store().endGesture() // nothing changed during the gesture

    expect(store().past).toHaveLength(pastLen) // no phantom undo step
    expect(store().future).toHaveLength(1) // redo stack preserved
    expect(store().dirty).toBe(false) // a clean doc is not falsely dirtied
  })

  it('a gesture that changes the doc records exactly one undo step', () => {
    const el = createShape({ x: 0 })
    store().addElements([el])
    const before = store().doc
    const pastLen = store().past.length

    store().beginGesture()
    store().updateElements([el.id], { x: 20 })
    store().updateElements([el.id], { x: 40 })
    store().endGesture()

    expect(store().past).toHaveLength(pastLen + 1)
    expect(store().past[store().past.length - 1]).toBe(before)
    expect(store().dirty).toBe(true)
    store().undo()
    expect(store().doc).toBe(before)
  })
})

describe('rich text editing', () => {
  it('leaving an empty placeholder keeps its prompt and adds no undo step', () => {
    const title = { ...createText({ text: '' }), placeholder: 'title' } as TextElement
    store().addElements([title])
    const steps = store().past.length
    store().startTextEdit(title.id)
    store().stopTextEdit()
    expect(findElement(store().doc.pages[0], title.id)).toBeDefined()
    expect(store().past.length).toBe(steps)
    // typed and then cleared, it stays too: an empty placeholder shows its prompt again
    store().startTextEdit(title.id)
    store().setEditedText(title.id, [{ runs: [{ text: 'Q3' }] }])
    store().setEditedText(title.id, [{ runs: [{ text: '' }] }])
    store().stopTextEdit()
    expect((findElement(store().doc.pages[0], title.id) as TextElement).text).toBe('')
    // an ordinary text box left empty still goes away
    const box = createText({ text: '' })
    store().addElements([box])
    store().startTextEdit(box.id)
    store().stopTextEdit()
    expect(findElement(store().doc.pages[0], box.id)).toBeUndefined()
  })

  it('a text edit session with style commands is one undo step', () => {
    const el = createText({ text: 'Hello world' })
    store().addElements([el])
    const before = store().doc
    store().startTextEdit(el.id)
    store().setEditedText(el.id, [{ runs: [{ text: 'Hello brave world' }] }])
    const revision = store().textRevision
    store().textSelection = { id: el.id, start: 6, end: 11 }
    styleText([el.id], { fontWeight: 700 })
    // the editing box re-renders after a style command, never after typing
    expect(store().textRevision).toBe(revision + 1)
    const styled = findElement(store().doc.pages[0], el.id) as TextElement
    expect(styled.text).toBe('Hello brave world')
    expect(styled.paragraphs?.[0].runs[1]).toEqual({ text: 'brave', fontWeight: 700 })
    store().stopTextEdit()
    expect(store().textSelection).toBeNull()
    store().undo()
    expect(store().doc).toBe(before)
  })

  it('undo inside a text box steps back through its typing and style commands in order', () => {
    const el = createText({ text: '' })
    store().addElements([el])
    const before = store().doc
    const text = () => findElement(store().doc.pages[0], el.id) as TextElement
    // the whole text selected: Ctrl+B styles the box
    const bold = () => text().fontWeight === 700
    store().startTextEdit(el.id)
    // typing, Ctrl+B on it, more typing
    store().setEditedText(el.id, [{ runs: [{ text: 'H' }] }])
    store().setEditedText(el.id, [{ runs: [{ text: 'Hello' }] }])
    store().textSelection = { id: el.id, start: 0, end: 5 }
    styleText([el.id], { fontWeight: 700 })
    store().setEditedText(el.id, [{ runs: [{ text: 'Hello world' }] }])
    const revision = store().textRevision
    store().undo()
    expect(text().text).toBe('Hello')
    expect(bold()).toBe(true)
    // the editing box shows the restored runs
    expect(store().textRevision).toBeGreaterThan(revision)
    expect(store().editingTextId).toBe(el.id)
    store().undo()
    expect(text().text).toBe('Hello')
    expect(bold()).toBe(false)
    store().undo()
    expect(text().text).toBe('')
    expect(store().editingTextId).toBe(el.id)
    // redo replays them in order
    store().redo()
    store().redo()
    expect(bold()).toBe(true)
    store().redo()
    expect(text().text).toBe('Hello world')
    // the session is still one undo step once it ends
    store().stopTextEdit()
    store().undo()
    expect(store().doc).toBe(before)
  })

  it('without a selection the toolbar styles the whole box', () => {
    const el = createText({ text: 'Hello world' })
    store().addElements([el])
    store().startTextEdit(el.id)
    store().textSelection = { id: el.id, start: 3, end: 3 }
    styleText([el.id], { color: '#ff0000' })
    const styled = findElement(store().doc.pages[0], el.id) as TextElement
    expect(styled.color).toBe('#ff0000')
    expect(styled.paragraphs).toBeUndefined()
  })
})

describe('Edit Points', () => {
  it('turns the outline into a path and edits it as one undo step', () => {
    const el = createShape({ shapeId: 'circle' })
    store().addElements([el])
    const before = store().doc
    store().startEditPoints(el.id)
    expect(store().pointsId).toBe(el.id)
    const path = (findElement(store().doc.pages[0], el.id) as ShapeElement).path!
    // absolute commands only: the circle's arcs became curves
    expect(path).toMatch(/^M[-\d. ]+(C[-\d. ]+)+Z$/)
    store().moveShapeVertex(el.id, 0, 50, 10)
    store().stopEditPoints()
    expect(store().pointsId).toBeNull()
    expect((findElement(store().doc.pages[0], el.id) as ShapeElement).path).not.toBe(path)
    store().undo()
    expect(store().doc).toBe(before)
  })
})

describe('guides', () => {
  it("showing guides adds PowerPoint's centre guides; moving off the slide removes one", () => {
    store().showGuides()
    expect(store().doc.guides).toEqual([
      { orient: 'v', pos: 500 },
      { orient: 'h', pos: 400 },
    ])
    store().addGuide('v')
    expect(store().doc.guides).toHaveLength(3)
    store().moveGuide(2, 120)
    expect(store().doc.guides![2]).toEqual({ orient: 'v', pos: 120 })
    // dropped beyond the slide: gone
    store().dropGuide(2, -10)
    expect(store().doc.guides).toHaveLength(2)
    store().dropGuide(1, 300)
    expect(store().doc.guides![1]).toEqual({ orient: 'h', pos: 300 })
  })
})

describe('auto layout', () => {
  it('an edit on a right-to-left page keeps its rows running right to left', () => {
    const doc = createDocument({ width: 1440, height: 900 })
    doc.kind = 'site'
    const say = (id: string, x: number, text: string) =>
      createText({
        id,
        x,
        y: 0,
        width: 200,
        height: 40,
        text,
        autoHeight: false,
        layout: { width: 'fixed', height: 'fixed' },
      })
    // a row laid out right to left: its first child at the right edge
    const row: GroupElement = {
      id: 'row',
      type: 'group',
      x: 0,
      y: 0,
      width: 1440,
      height: 40,
      rotation: 0,
      opacity: 1,
      children: [say('a', 1240, 'مرحبا بكم في موقعنا'), say('b', 1030, 'نحن نخبز الخبز كل صباح')],
      autoLayout: {
        direction: 'row',
        gap: 10,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      layout: { width: 'fill', height: 'hug' },
    }
    doc.pages[0] = {
      ...doc.pages[0]!,
      height: 900,
      autoLayout: {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      elements: [row],
    }
    store().loadDoc(doc)
    store().updateElements(['a'], { color: '#cc0000' })
    const page = store().doc.pages[0]!
    expect(findElement(page, 'a')!.x).toBe(1240)
    expect(findElement(page, 'b')!.x).toBe(1030)
  })

  // design t06 (2026-11-05): the AI added an FAQ to page 3 while page 1 was on show; the
  // page kept its 4400 px and the section fell below its edge
  it('an edit on a page not on show lays that page out too: a section added at the end grows it', () => {
    const doc = createDocument({ width: 1440, height: 900 })
    doc.kind = 'site'
    const column = {
      direction: 'column' as const,
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start' as const,
      justify: 'start' as const,
    }
    const band = (id: string, y: number): ShapeElement =>
      createShape({
        id,
        x: 0,
        y,
        width: 1440,
        height: 400,
        layout: { width: 'fill', height: 'fixed' },
      })
    doc.pages = [
      { ...doc.pages[0]!, id: 'p1', height: 400, autoLayout: column, elements: [band('a', 0)] },
      {
        ...doc.pages[0]!,
        id: 'p2',
        height: 800,
        autoLayout: column,
        elements: [band('b', 0), band('c', 400)],
      },
    ]
    store().loadDoc(doc)
    const first = store().doc.pages[0]
    const next = { ...store().doc, pages: [first!, structuredClone(store().doc.pages[1]!)] }
    next.pages[1]!.elements.push(band('faq', 900))
    store().replaceDocument(next)
    const page = store().doc.pages[1]!
    expect(findElement(page, 'faq')!.y).toBe(800)
    expect(page.height).toBe(1200)
    // a page the edit did not touch is left as it was
    expect(store().doc.pages[0]).toBe(first)
  })

  it("a text height the layout's minimum height overrides leaves the document as it was", () => {
    const text = createText({
      x: 0,
      y: 0,
      width: 300,
      height: 40,
      autoHeight: true,
      layout: { width: 'fixed', height: 'hug', minHeight: 40 },
    })
    const group: GroupElement = {
      id: 'al-group',
      type: 'group',
      x: 0,
      y: 0,
      width: 400,
      height: 40,
      rotation: 0,
      opacity: 1,
      children: [text],
      autoLayout: {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      layout: { width: 'fixed', height: 'hug' },
    }
    store().addElements([group])
    const before = store().doc
    // the canvas measures 20 px of lines; the layout keeps the box at its 40 px minimum
    store().updateElements([text.id], { height: 20 }, { noHistory: true })
    expect((findElement(store().doc.pages[0], text.id) as TextElement).height).toBe(40)
    expect(store().doc).toBe(before)
  })
})
