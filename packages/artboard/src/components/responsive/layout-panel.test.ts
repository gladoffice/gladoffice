// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The website Layout popover's controls write the document, each one undo step
// (docs/spec/editors.md, Auto layout and breakpoints; docs/spec/auto-layout.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import type { AutoLayout, CanvasElement, GroupElement, TextElement } from '../../types'
import { overrideAt } from '../../layout/breakpoints'
import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { ctaBarOf, pinPatch } from './ops'
import { preview } from './preview.svelte'
import LayoutPanel from './LayoutPanel.svelte'

afterEach(() => {
  preview.reset()
  document.body.replaceChildren()
})

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'row',
  gap: 10,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...more,
})
const shape = (id: string, x: number, more: object = {}) =>
  createShape({ id, x, y: 0, width: 100, height: 50, ...more })
const frame = (children: CanvasElement[], more: Partial<GroupElement> = {}): GroupElement => ({
  id: 'g',
  type: 'group',
  x: 0,
  y: 0,
  width: 500,
  height: 100,
  rotation: 0,
  opacity: 1,
  children,
  autoLayout: al(),
  ...more,
})

/** a website whose page holds `elements` */
function site(elements: CanvasElement[], kind: 'site' | 'app' = 'site') {
  const doc = { ...createDocument({ width: 1440, height: 900 }), kind }
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
}
const el = (id: string) => findElement(editor.page, id)!
const group = (id = 'g') => el(id) as GroupElement

/** the popover for `id`; `sync()` shows it again for the element as it now stands */
function panel(id: string) {
  const r = render(LayoutPanel, { props: { el: el(id) } })
  const sync = () => {
    void r.rerender({ el: el(id) })
    flushSync()
  }
  return { sync }
}

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!
/** a NumberField, typed into and left, as the user commits it */
async function commitField(selector: string, value: number) {
  const input = $<HTMLInputElement>(selector)
  await fireEvent.input(input, { target: { value: String(value) } })
  await fireEvent.blur(input)
  flushSync()
}
/** an alignment grid cell, by its place in the grid (all nine share the command) */
const cell = (place: string) =>
  $(`[data-command="responsive.layout.Alignment"][data-cell="${place}"]`)
/** a Width or Height option: both rows share the sizing commands */
const sizing = (axis: 'width' | 'height', command: string) =>
  document.querySelector<HTMLButtonElement>(`[data-axis="${axis}"] [data-command="${command}"]`)!

/** `fn` adds exactly one undo step, and Undo takes the document back */
async function oneStep(fn: () => unknown | Promise<unknown>) {
  const before = editor.doc
  const depth = editor.past.length
  await fn()
  flushSync()
  expect(editor.doc).not.toBe(before)
  expect(editor.past.length).toBe(depth + 1)
  editor.undo()
  expect(editor.doc.pages[0]).toEqual(before.pages[0])
  editor.redo()
}

describe('auto layout of a group', () => {
  it('the Auto layout switch turns a group into a layout frame in one step, and off again', async () => {
    site([
      frame([shape('a', 0), shape('b', 0, { y: 80 })], {
        autoLayout: undefined,
        x: 100,
        y: 100,
        height: 130,
      }),
    ])
    const { sync } = panel('g')
    const sw = $<HTMLButtonElement>('[data-command="responsive.layout.Auto layout"]')
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await oneStep(() => fireEvent.click(sw))
    // a stack of children becomes a column
    expect(group().autoLayout?.direction).toBe('column')
    sync()
    expect($('[data-command="responsive.layout.Auto layout"]').getAttribute('aria-checked')).toBe(
      'true',
    )
    // off: Remove auto layout, every child where it is drawn
    const placed = group().children.map((c) => [c.id, c.x, c.y])
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Auto layout"]')))
    expect(group().autoLayout).toBeUndefined()
    expect(group().children.map((c) => [c.id, c.x, c.y])).toEqual(placed)
  })

  it('at a breakpoint the switch is only shown, never written there', () => {
    site([frame([shape('a', 0)])])
    preview.set(768)
    panel('g')
    expect(document.querySelector('[data-command="responsive.layout.Auto layout"]')).toBeNull()
    expect($('[data-auto-state]').textContent).toBe('On')
  })

  it('Row and Column write the direction', async () => {
    site([frame([shape('a', 0), shape('b', 110)], { autoLayout: al({ direction: 'column' }) })])
    const { sync } = panel('g')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Row"]')))
    expect(group().autoLayout?.direction).toBe('row')
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Column"]'))
    expect(group().autoLayout?.direction).toBe('column')
  })

  it('the padding All field sets all four sides', async () => {
    site([frame([shape('a', 0)])])
    panel('g')
    await oneStep(() => commitField('[data-command="responsive.layout.All"]', 24))
    expect(group().autoLayout?.padding).toEqual({ t: 24, r: 24, b: 24, l: 24 })
  })

  it('Per side shows the four sides, each writing only its own', async () => {
    site([frame([shape('a', 0)], { autoLayout: al({ padding: { t: 8, r: 8, b: 8, l: 8 } }) })])
    const { sync } = panel('g')
    const toggle = $('[data-command="responsive.layout.Per side"]')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-padding-grid]')).not.toBeNull()
    // the All field gives way to the sides
    const shown = (selector: string) => document.querySelector(selector) !== null
    expect(shown('[data-command="responsive.layout.All"]')).toBe(false)
    expect(shown('[data-padding-grid] [data-command="responsive.layout.Top"]')).toBe(true)
    expect(shown('[data-padding-grid] [data-command="responsive.layout.Right"]')).toBe(true)
    expect(shown('[data-padding-grid] [data-command="responsive.layout.Bottom"]')).toBe(true)
    expect(shown('[data-padding-grid] [data-command="responsive.layout.Left"]')).toBe(true)
    await oneStep(() => commitField('[data-command="responsive.layout.Top"]', 1))
    sync()
    await commitField('[data-command="responsive.layout.Right"]', 2)
    sync()
    await commitField('[data-command="responsive.layout.Bottom"]', 3)
    sync()
    await commitField('[data-command="responsive.layout.Left"]', 4)
    expect(group().autoLayout?.padding).toEqual({ t: 1, r: 2, b: 3, l: 4 })
    // back to one field
    await fireEvent.click($('[data-command="responsive.layout.Per side"]'))
    expect(shown('[data-command="responsive.layout.All"]')).toBe(true)
  })

  it('unequal sides open Per side by themselves', () => {
    site([frame([shape('a', 0)], { autoLayout: al({ padding: { t: 1, r: 2, b: 1, l: 2 } }) })])
    panel('g')
    flushSync()
    expect($('[data-command="responsive.layout.Per side"]').getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('on a right-to-left page Left and Right write the stored end and start', async () => {
    const words = createText({ id: 'w', x: 0, y: 0, text: 'مرحبا بكم في موقعنا الجديد' })
    site([frame([words], { autoLayout: al({ padding: { t: 0, r: 5, b: 0, l: 9 } }) })])
    const { sync } = panel('g')
    flushSync()
    // unequal sides: Per side is already open
    expect($('[data-command="responsive.layout.Per side"]').getAttribute('aria-pressed')).toBe(
      'true',
    )
    // the Right field shows the start side (l), the Left field the end side (r)
    expect([
      $<HTMLInputElement>('[data-command="responsive.layout.Right"]').value,
      $<HTMLInputElement>('[data-command="responsive.layout.Left"]').value,
    ]).toEqual(['9', '5'])
    await commitField('[data-command="responsive.layout.Right"]', 20)
    expect(group().autoLayout?.padding).toMatchObject({ l: 20, r: 5 })
    sync()
    await commitField('[data-command="responsive.layout.Left"]', 30)
    expect(group().autoLayout?.padding).toMatchObject({ l: 20, r: 30 })
  })

  it('Wrap writes autoLayout.wrap on a row', async () => {
    site([frame([shape('a', 0), shape('b', 110)])])
    const { sync } = panel('g')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Wrap"]')))
    expect(group().autoLayout?.wrap).toBe(true)
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Wrap"]'))
    expect(group().autoLayout?.wrap).toBe(false)
  })

  it('a column offers no Wrap', () => {
    site([frame([shape('a', 0)], { autoLayout: al({ direction: 'column' }) })])
    panel('g')
    expect(document.querySelector('[data-command="responsive.layout.Wrap"]')).toBeNull()
  })

  it('the alignment cell writes justify along the main axis and align across', async () => {
    site([frame([shape('a', 0)])])
    const { sync } = panel('g')
    // a row: columns are the main axis
    await oneStep(() => fireEvent.click(cell('1-2')))
    expect(group().autoLayout).toMatchObject({ justify: 'end', align: 'center' })
    sync()
    expect(cell('1-2').getAttribute('aria-checked')).toBe('true')
    expect(cell('1-2').getAttribute('aria-label')).toBe('Middle right')
    // the arrows move the choice through the grid
    await fireEvent.keyDown(cell('1-2'), { key: 'ArrowDown' })
    expect(group().autoLayout).toMatchObject({ justify: 'end', align: 'end' })
    sync()
    // the middle cell centres both ways
    expect(cell('1-1').getAttribute('aria-label')).toBe('Center')
    await fireEvent.click(cell('1-1'))
    expect(group().autoLayout).toMatchObject({ justify: 'center', align: 'center' })
  })

  it('in a column the alignment cell writes justify down and align across', async () => {
    site([frame([shape('a', 0)], { autoLayout: al({ direction: 'column' }) })])
    panel('g')
    await fireEvent.click(cell('2-1'))
    expect(group().autoLayout).toMatchObject({ justify: 'end', align: 'center' })
  })

  it('the alignment cell keeps Space between and Stretch', async () => {
    site([
      frame([shape('a', 0)], { autoLayout: al({ justify: 'space-between', align: 'stretch' }) }),
    ])
    const { sync } = panel('g')
    // every cell of the kept axis shows on
    expect(cell('0-0').getAttribute('aria-checked')).toBe('true')
    expect(cell('2-2').getAttribute('aria-checked')).toBe('true')
    const before = editor.doc
    await fireEvent.click(cell('2-2'))
    expect(group().autoLayout).toMatchObject({ justify: 'space-between', align: 'stretch' })
    // nothing to write: no undo step
    expect(editor.doc).toBe(before)
    // with only Stretch on, the cell writes the main axis
    await fireEvent.click($('[data-command="responsive.layout.Space between"]'))
    sync()
    await fireEvent.click(cell('0-2'))
    expect(group().autoLayout).toMatchObject({ justify: 'end', align: 'stretch' })
  })

  it('Space between and Stretch toggle on and back to start', async () => {
    site([frame([shape('a', 0)], { autoLayout: al({ justify: 'center', align: 'center' }) })])
    const { sync } = panel('g')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Space between"]')))
    expect(group().autoLayout?.justify).toBe('space-between')
    sync()
    expect($('[data-command="responsive.layout.Space between"]').getAttribute('aria-pressed')).toBe(
      'true',
    )
    await fireEvent.click($('[data-command="responsive.layout.Space between"]'))
    expect(group().autoLayout?.justify).toBe('start')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Stretch"]')))
    expect(group().autoLayout?.align).toBe('stretch')
    sync()
    expect($('[data-command="responsive.layout.Stretch"]').getAttribute('aria-pressed')).toBe(
      'true',
    )
    await fireEvent.click($('[data-command="responsive.layout.Stretch"]'))
    expect(group().autoLayout?.align).toBe('start')
  })
})

describe('sizing, pinning and constraints of an element', () => {
  it('Width and Height write Fixed, Fill, Hug and Ratio', async () => {
    site([frame([shape('a', 0), createText({ id: 't', x: 110, y: 0, width: 200, height: 40 })])])
    const p = panel('a')
    // a shape cannot hug its content; a picture or shape can keep its ratio
    expect(sizing('width', 'responsive.layout.Hug')).toBeNull()
    await oneStep(() => fireEvent.click(sizing('width', 'responsive.layout.Fill|sizing')))
    expect(el('a').layout?.width).toBe('fill')
    p.sync()
    await fireEvent.click(sizing('width', 'responsive.layout.Fixed|sizing'))
    expect(el('a').layout?.width).toBe('fixed')
    await oneStep(() => fireEvent.click(sizing('height', 'responsive.layout.Ratio')))
    expect(el('a').layout?.height).toBe('ratio')
    p.sync()
    await fireEvent.click(sizing('height', 'responsive.layout.Fill|sizing'))
    expect(el('a').layout?.height).toBe('fill')
    p.sync()
    await fireEvent.click(sizing('height', 'responsive.layout.Fixed|sizing'))
    expect(el('a').layout?.height).toBe('fixed')
    document.body.replaceChildren()
    // a text hugs, and has no ratio
    panel('t')
    expect(sizing('height', 'responsive.layout.Ratio')).toBeNull()
    await fireEvent.click(sizing('width', 'responsive.layout.Hug'))
    expect(el('t').layout?.width).toBe('hug')
  })

  it('Fixed when scrolling In place pins the element where it stands', async () => {
    site([frame([shape('a', 0)])])
    const { sync } = panel('a')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.In place"]')))
    expect(el('a').layout).toMatchObject(pinPatch('stay'))
    sync()
    expect($('[data-command="responsive.layout.In place"]').getAttribute('aria-pressed')).toBe(
      'true',
    )
    await fireEvent.click($('[data-command="responsive.layout.Off"]'))
    expect(el('a').layout?.pin).toBeUndefined()
  })

  it('the Horizontal and Vertical constraint menus write each axis, keeping the other', async () => {
    site([shape('a', 200)])
    const { sync } = panel('a')
    const h = $<HTMLSelectElement>('[data-command="responsive.layout.Horizontal"]')
    expect([...h.options].map((o) => o.value)).toEqual([
      'left',
      'right',
      'left-right',
      'center',
      'scale',
    ])
    await oneStep(() => fireEvent.change(h, { target: { value: 'center' } }))
    expect(el('a').layout?.constraints).toEqual({ h: 'center', v: 'top' })
    sync()
    await fireEvent.change($('[data-command="responsive.layout.Vertical"]'), {
      target: { value: 'bottom' },
    })
    expect(el('a').layout?.constraints).toEqual({ h: 'center', v: 'bottom' })
    sync()
    await fireEvent.change($('[data-command="responsive.layout.Horizontal"]'), {
      target: { value: 'right' },
    })
    expect(el('a').layout?.constraints).toEqual({ h: 'right', v: 'bottom' })
  })

  it('an element in the flow has no constraints until it ignores auto layout', async () => {
    site([frame([shape('a', 0)])])
    const { sync } = panel('a')
    expect(document.querySelector('[data-command="responsive.layout.Horizontal"]')).toBeNull()
    await fireEvent.click($('[data-command="responsive.layout.Ignore auto layout"]'))
    expect(el('a').layout?.absolute).toBe(true)
    sync()
    expect(document.querySelector('[data-command="responsive.layout.Horizontal"]')).not.toBeNull()
  })
})

describe('at tablet and phone', () => {
  const tablet = () => preview.set(768)
  const phone = () => preview.set(390)

  it('text Align Left, Center and Right write the tablet override only', async () => {
    site([frame([createText({ id: 't', x: 0, y: 0, align: 'right' })])])
    tablet()
    const { sync } = panel('t')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Center"]')))
    expect(el('t').responsive?.tablet?.align).toBe('center')
    expect((el('t') as TextElement).align).toBe('right')
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Left"]'))
    expect(el('t').responsive?.tablet?.align).toBe('left')
    sync()
    // the desktop value again: nothing overridden
    await fireEvent.click($('[data-command="responsive.layout.Right"]'))
    expect(el('t').responsive?.tablet?.align).toBeUndefined()
  })

  it('Collapse into a menu writes the breakpoint, and off writes nothing where nothing above collapses', async () => {
    site([frame([shape('a', 0)])])
    phone()
    const { sync } = panel('g')
    const sw = () => $('[data-command="responsive.layout.Collapse into a menu"]')
    await oneStep(() => fireEvent.click(sw()))
    expect(group().responsive?.phone?.collapse).toBe(true)
    sync()
    await fireEvent.click(sw())
    expect(overrideAt(group().responsive, 'phone').collapse).toBeUndefined()
    expect(group().responsive?.phone?.collapse).toBeUndefined()
  })

  it('off at phone under a tablet menu writes false', async () => {
    site([frame([shape('a', 0)], { responsive: { tablet: { collapse: true } } })])
    phone()
    panel('g')
    const sw = $('[data-command="responsive.layout.Collapse into a menu"]')
    // phone inherits the tablet menu
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await fireEvent.click(sw)
    expect(group().responsive?.phone?.collapse).toBe(false)
    expect(group().responsive?.tablet?.collapse).toBe(true)
  })

  it("Reset to desktop and Reset to tablet drop only that breakpoint's overrides", async () => {
    site([
      frame([
        shape('a', 0, {
          responsive: { tablet: { hidden: true }, phone: { hidden: false } },
        }),
      ]),
    ])
    tablet()
    const p = panel('a')
    const reset = () => $<HTMLButtonElement>('[data-reset-breakpoint]')
    expect(reset().textContent!.trim()).toBe('Reset to desktop')
    expect(reset().disabled).toBe(false)
    await oneStep(() => fireEvent.click(reset()))
    expect(el('a').responsive?.tablet).toBeUndefined()
    expect(el('a').responsive?.phone).toEqual({ hidden: false })
    p.sync()
    expect(reset().disabled).toBe(true)
    document.body.replaceChildren()
    phone()
    panel('a')
    expect(reset().textContent!.trim()).toBe('Reset to tablet')
    await fireEvent.click(reset())
    expect(el('a').responsive?.phone).toBeUndefined()
  })

  it('Hide on tablet and Hide on phone hide the element at that breakpoint', async () => {
    site([frame([shape('a', 0), shape('b', 110)])])
    tablet()
    const p = panel('a')
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Hide on tablet"]')))
    expect(el('a').responsive?.tablet?.hidden).toBe(true)
    p.sync()
    await fireEvent.click($('[data-command="responsive.layout.Hide on tablet"]'))
    expect(el('a').responsive?.tablet?.hidden).toBeFalsy()
    document.body.replaceChildren()
    phone()
    panel('b')
    await fireEvent.click($('[data-command="responsive.layout.Hide on phone"]'))
    expect(el('b').responsive?.phone?.hidden).toBe(true)
  })

  it('Swipe row writes the phone row, Accordion the phone column', async () => {
    site([
      frame([shape('a', 0), shape('b', 110)]),
      frame([shape('c', 0), shape('d', 0, { y: 60 })], {
        id: 'col',
        y: 200,
        autoLayout: al({ direction: 'column' }),
      }),
    ])
    phone()
    panel('g')
    expect(document.querySelector('[data-command="responsive.layout.Accordion"]')).toBeNull()
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Swipe row"]')))
    expect(group().responsive?.phone?.autoLayout?.swipe).toBe(true)
    document.body.replaceChildren()
    panel('col')
    expect(document.querySelector('[data-command="responsive.layout.Swipe row"]')).toBeNull()
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Accordion"]')))
    expect(group('col').responsive?.phone?.accordion).toBe(true)
  })

  it('Sticky call to action makes a linked element the page’s phone bar, and off clears it', async () => {
    site([frame([shape('a', 0, { link: 'https://example.com' })])])
    phone()
    const { sync } = panel('a')
    await oneStep(() =>
      fireEvent.click($('[data-command="responsive.layout.Sticky call to action"]')),
    )
    expect(ctaBarOf(editor.page)).toBe('a')
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Sticky call to action"]'))
    expect(ctaBarOf(editor.page)).toBeUndefined()
  })

  it('Move earlier and Move later reorder the flow at this breakpoint only', async () => {
    site([frame([shape('a', 0), shape('b', 110), shape('c', 220)])])
    tablet()
    const { sync } = panel('b')
    const order = (id: string) => overrideAt(el(id).responsive, 'tablet').order
    await oneStep(() => fireEvent.click($('[data-command="responsive.layout.Move earlier"]')))
    expect([order('b'), order('a'), order('c')]).toEqual([0, 1, undefined])
    // the desktop order stands
    expect(group().children.map((c) => c.id)).toEqual(['a', 'b', 'c'])
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Move later"]'))
    expect([order('a'), order('b'), order('c')]).toEqual([undefined, undefined, undefined])
    sync()
    await fireEvent.click($('[data-command="responsive.layout.Move later"]'))
    expect([order('b'), order('c')]).toEqual([2, 1])
  })

  it('Set focal point arms and disarms the picker for the picture', async () => {
    site([frame([createImage({ id: 'pic', x: 0, y: 0, width: 200, height: 200 })])])
    tablet()
    const { sync } = panel('pic')
    const btn = () => $<HTMLButtonElement>('[data-command="responsive.layout.Set focal point"]')
    await fireEvent.click(btn())
    expect(preview.focalPick).toBe('pic')
    sync()
    expect(btn().getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(btn())
    expect(preview.focalPick).toBeNull()
  })
})
