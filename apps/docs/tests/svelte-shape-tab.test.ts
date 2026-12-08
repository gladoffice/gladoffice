// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { flushSync, mount, unmount, tick } from 'svelte'
import { pickMoreColor, typeMoreColor } from './helpers/more-colors'
import { LANGS, type Lang } from '@gladoffice/i18n'
import {
  buildShapeParagraphXml,
  parseDocx,
  saveDocx,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { shapeWrapOf } from '@gladoffice/docs-core/editor/floating-z-order'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { WRAP_OPTIONS } from '../src/renderer/wrap-options'
import { createShapeTabActions, type ShapeTabProps } from '../src/renderer/shape-tab-actions'
import ShapeTab from '../src/web-svelte/ShapeFormatTab.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

// More Colors loads its square asynchronously, and while a test waits ProseMirror measures the
// selection, which jsdom's Range cannot
Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: () => new DOMRect(),
})

vi.mock('react', () => {
  throw new Error('Svelte Shape Format must not load React')
})
const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  document.body.replaceChildren()
})
const initialBox = (): TextboxDisplay => ({
  prst: 'rect',
  fill: '4472C4',
  borderColor: '2F5496',
  widthPx: 189,
  heightPx: 113,
  textColor: 'FFFFFF',
  paras: [
    { runs: [{ text: 'first ' }, { text: 'second', italic: true }], align: 'center' },
    { runs: [{ text: 'third' }], align: 'center' },
  ],
})
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [0, 1]
        .map((index) => ({
          type: 'docProtected',
          attrs: {
            blockType: 'passthrough',
            docxIndex: index,
            textboxes: [
              initialBox(),
              { ...initialBox(), paras: [{ runs: [{ text: 'sibling' }] }] },
            ],
          },
        }))
        .concat([{ type: 'docParagraph' } as never]),
    },
  })
  editor.commands.setNodeSelection(0)
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function render(editor = makeEditor()) {
  const props = createComponentProps<ShapeTabProps & { lang: Lang }>({
    mainEditor: editor,
    formatState: computeFormatState(editor),
    canEdit: true,
    documentKey: 'first',
    lang: 'en',
  })
  const host = document.body.appendChild(document.createElement('div'))
  const refresh = () => {
    props.formatState = computeFormatState(props.mainEditor)
  }
  editor.on('transaction', refresh)
  const instance = flushSync(() => mount(ShapeTab, { target: host, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      editor.off('transaction', refresh)
      await unmount(instance)
    }
  }
  cleanups.push(dispose)
  const actions = createShapeTabActions(() => props)
  cleanups.push(() => actions.dispose())
  return { host, props, editor, dispose, actions, refresh }
}
function box(editor: Editor, node = 0, index = 0): TextboxDisplay {
  return editor.state.doc.child(node).attrs.textboxes[index]
}
function runs(editor: Editor) {
  return box(editor).paras.flatMap((para) => para.runs)
}
function button(host: HTMLElement, name: string) {
  return [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => el.getAttribute('aria-label') === name || el.textContent?.trim() === name,
  )!
}
function click(el: HTMLElement) {
  flushSync(() => el.click())
}
function key(el: HTMLElement, key: string) {
  flushSync(() =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
  )
}
async function color(host: HTMLElement, label: string, hex: string | null) {
  click(button(host, label))
  if (hex === null) click(host.querySelector('.gcp-auto')!)
  else await pickMoreColor(host, `#${hex}`)
}
function subEditor() {
  const sub = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textboxSubExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Selected other' }] }],
    },
  })
  sub.commands.setTextSelection({ from: 1, to: 9 })
  cleanups.push(() => {
    if (!sub.isDestroyed) sub.destroy()
  })
  return sub
}
it('shape fill and outline preserve geometry text sibling boxes and other nodes', async () => {
  const { host, editor } = render()
  const before = structuredClone(editor.getJSON())
  await color(host, 'Shape Fill', 'FF0000')
  await color(host, 'Shape Outline', '00FF00')
  expect(box(editor)).toEqual({ ...initialBox(), fill: 'FF0000', borderColor: '00FF00' })
  expect(box(editor, 0, 1)).toEqual(before.content![0].attrs!.textboxes[1])
  expect(editor.state.doc.child(1).toJSON()).toEqual(before.content![1])
  await color(host, 'Shape Fill', null)
  await color(host, 'Shape Outline', null)
  expect(box(editor)).not.toHaveProperty('fill')
  expect(box(editor)).not.toHaveProperty('borderColor')
  for (let i = 0; i < 4; i++) expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
  for (let i = 0; i < 4; i++) expect(editor.commands.redo()).toBe(true)
  expect(box(editor).widthPx).toBe(189)
})
it('shape object text controls apply marks color and alignment with isolated undo', async () => {
  const { host, editor } = render()
  const before = editor.getJSON()
  for (const [mark, label] of [
    ['bold', 'ribbonBoldTip'],
    ['italic', 'ribbonItalicTip'],
    ['underline', 'ribbonUnderlineTip'],
  ] as const) {
    click(button(host, translate('en', label)))
    expect(runs(editor).every((run) => run[mark] === true)).toBe(true)
    expect(button(host, translate('en', label)).getAttribute('aria-pressed')).toBe('true')
  }
  await color(host, 'Font Color', 'FF0000')
  expect(runs(editor).every((run) => run.color === 'FF0000')).toBe(true)
  await color(host, 'Font Color', null)
  expect(runs(editor).every((run) => !('color' in run))).toBe(true)
  for (const [align, label] of [
    ['left', 'ribbonAlignLeftTip'],
    ['center', 'ribbonAlignCenterTip'],
    ['right', 'ribbonAlignRightTip'],
    ['justify', 'ribbonJustifyTip'],
  ] as const) {
    click(button(host, translate('en', label)))
    expect(box(editor).paras.every((para) => para.align === align)).toBe(true)
  }
  click(button(host, translate('en', 'ribbonBoldTip')))
  expect(runs(editor).every((run) => !('bold' in run))).toBe(true)
  for (let i = 0; i < 10; i++) expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})
it('shape controls route text formatting into the active textbox selection', async () => {
  const { host, editor, refresh } = render()
  const sub = subEditor()
  const before = editor.getJSON()
  flushSync(() => {
    setActiveSubEditor(sub)
    refresh()
  })
  click(button(host, translate('en', 'ribbonBoldTip')))
  expect(
    sub.state.doc.firstChild!.firstChild!.marks.some((mark) => mark.type.name === 'bold'),
  ).toBe(true)
  expect(sub.state.doc.firstChild!.lastChild!.marks).toHaveLength(0)
  await color(host, 'Font Color', 'FF0000')
  expect(
    sub.state.doc.firstChild!.firstChild!.marks.find((mark) => mark.type.name === 'docTextStyle')
      ?.attrs.color,
  ).toBe('FF0000')
  click(button(host, translate('en', 'ribbonAlignRightTip')))
  expect(sub.state.doc.firstChild!.attrs.align).toBe('right')
  expect(editor.getJSON()).toEqual(before)
  expect(sub.commands.undo()).toBe(true)
  expect(sub.commands.undo()).toBe(true)
  expect(sub.commands.undo()).toBe(true)
  expect(sub.state.doc.firstChild!.firstChild!.marks).toHaveLength(0)
})
it('shape wrapping preserves six modes and stacking preserves all four commands', () => {
  const { host, editor } = render()
  const wrap = host.querySelector<HTMLElement>('[role="combobox"]')!
  for (const { value } of WRAP_OPTIONS) {
    click(wrap)
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(6)
    click(host.querySelector(`[role="option"][data-value="${value ?? ''}"]`)!)
    expect(shapeWrapOf(box(editor))).toBe(value)
  }
  for (const [label, z] of [
    ['appBringToFront', 1],
    ['appBringForward', 2],
    ['appSendBackward', 1],
    ['appSendToBack', 0],
  ] as const) {
    click(button(host, translate('en', label)))
    expect(box(editor).z).toBe(z)
  }
  expect(box(editor)).toMatchObject({
    widthPx: 189,
    heightPx: 113,
    fill: '4472C4',
    paras: initialBox().paras,
  })
  expect(box(editor, 0, 1)).toEqual({ ...initialBox(), paras: [{ runs: [{ text: 'sibling' }] }] })
})
it('line shapes hide fill and readonly textbox models hide text controls', async () => {
  const { host, editor } = render()
  flushSync(() =>
    editor.commands.updateAttributes('docProtected', {
      textboxes: [{ ...initialBox(), prst: 'line', readOnly: true }],
    }),
  )
  expect(button(host, 'Shape Fill')).toBeUndefined()
  expect(button(host, 'Shape Outline')).toBeTruthy()
  expect(button(host, translate('en', 'ribbonBoldTip'))).toBeUndefined()
  await color(host, 'Shape Outline', 'FF0000')
  expect(box(editor).borderColor).toBe('FF0000')
})
it.each([
  'selection',
  'document',
  'mutation',
  'permission',
  'editable',
  'owner',
  'subeditor',
  'destroy',
  'dispose',
] as const)('captured shape palette rejects stale %s', async (reason) => {
  const { host, editor, props, dispose, actions } = render()
  click(button(host, 'Shape Fill'))
  const apply = await typeMoreColor(host, '#ff0000')
  const captured = actions.capture()
  if (reason === 'selection') flushSync(() => editor.commands.setNodeSelection(1))
  if (reason === 'document')
    flushSync(() => {
      props.documentKey = 'second'
    })
  if (reason === 'mutation')
    flushSync(() => editor.commands.updateAttributes('docProtected', { label: 'changed' }))
  if (reason === 'permission')
    flushSync(() => {
      props.canEdit = false
    })
  if (reason === 'editable') flushSync(() => editor.setEditable(false))
  if (reason === 'owner')
    flushSync(() => {
      props.mainEditor = makeEditor()
      props.formatState = computeFormatState(props.mainEditor)
    })
  if (reason === 'subeditor') flushSync(() => setActiveSubEditor(subEditor()))
  if (reason === 'destroy') flushSync(() => editor.destroy())
  if (reason === 'dispose') {
    await dispose()
    actions.dispose()
  }
  flushSync(() => apply.click())
  expect(actions.style('fill', 'FF0000', captured)).toBe(false)
  if (!editor.isDestroyed) expect(box(editor).fill).toBe('4472C4')
})
it('captured textbox colors reject moved text selections and changed textbox documents', () => {
  const { actions, refresh } = render()
  const sub = subEditor()
  flushSync(() => {
    setActiveSubEditor(sub)
    refresh()
  })
  const selection = actions.capture()
  sub.commands.setTextSelection({ from: 10, to: 14 })
  expect(actions.color('FF0000', selection)).toBe(false)
  const document = actions.capture()
  sub.commands.insertContent('new')
  expect(actions.color('FF0000', document)).toBe(false)
})
it('shape menus support keyboard Escape outside dismissal and stale wrap rejection', async () => {
  const { host, editor } = render()
  const fill = button(host, 'Shape Fill')
  fill.focus()
  key(fill, 'ArrowDown')
  await tick()
  await vi.waitFor(() => expect(document.activeElement).toBe(host.querySelector('.gcp-auto')))
  key(document.activeElement as HTMLElement, 'Escape')
  expect(host.querySelector('.gcp-palette')).toBeNull()
  expect(document.activeElement).toBe(fill)
  click(fill)
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  flushSync()
  expect(host.querySelector('.gcp-palette')).toBeNull()
  click(host.querySelector('[role="combobox"]')!)
  const option = host.querySelector<HTMLElement>('[role="option"][data-value="behind"]')!
  flushSync(() => editor.commands.setNodeSelection(1))
  click(option)
  expect(shapeWrapOf(box(editor))).toBeNull()
  expect(shapeWrapOf(box(editor, 1))).toBeNull()
})
it('Svelte Shape Format translates all 21 languages live while retaining palette focus', () => {
  const { host, props, editor } = render()
  click(button(host, 'Shape Fill'))
  const cell = host.querySelector<HTMLElement>('[role="gridcell"]')!
  cell.focus()
  const before = editor.getJSON()
  for (const lang of LANGS) {
    flushSync(() => {
      props.lang = lang
    })
    expect(button(host, translate(lang, 'ribbonShapeFill'))).toBeTruthy()
    expect(button(host, translate(lang, 'ribbonBoldTip'))).toBeTruthy()
    expect(host.querySelector('[role="combobox"]')!.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonWrapText'),
    )
    expect(document.activeElement).toBe(cell)
  }
  expect(editor.getJSON()).toEqual(before)
})
it('shape formatting and arrangement survive DOCX save and reopen', async () => {
  const xml = buildShapeParagraphXml({
    prst: 'rect',
    widthEmu: 1800000,
    heightEmu: 1080000,
    id: 101,
    fillHex: '4472C4',
    borderHex: '2F5496',
    withTextbox: true,
  })
  const parsed = await parseDocx(await buildDocx({ bodyXml: xml }))
  const editor = makeEditor()
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  editor.commands.setNodeSelection(0)
  editor.commands.updateAttributes('docProtected', { textboxes: [initialBox()] })
  const { host } = render(editor)
  await color(host, 'Shape Fill', 'FF0000')
  await color(host, 'Shape Outline', '00FF00')
  click(button(host, translate('en', 'ribbonBoldTip')))
  await color(host, 'Font Color', '0000FF')
  click(button(host, translate('en', 'ribbonAlignRightTip')))
  click(button(host, translate('en', 'appBringToFront')))
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const reopened = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
  const saved = reopened.blocks.flatMap((block) => block.textboxes ?? [])[0]
  expect(saved).toMatchObject({
    fill: 'FF0000',
    borderColor: '00FF00',
    widthPx: 189,
    heightPx: 113,
    floating: true,
    z: 1,
  })
  expect(saved.paras.every((para) => para.align === 'right')).toBe(true)
  expect(
    saved.paras.flatMap((para) => para.runs).every((run) => run.bold && run.color === '0000FF'),
  ).toBe(true)
})

it.each(['permission', 'editable', 'destroy', 'dispose'] as const)(
  'shape commands reject current %s restrictions',
  (reason) => {
    const { host, props, editor, actions } = render()
    const before = editor.getJSON()
    flushSync(() => {
      if (reason === 'permission') props.canEdit = false
      if (reason === 'editable') editor.setEditable(false)
      if (reason === 'destroy') editor.destroy()
      if (reason === 'dispose') actions.dispose()
    })
    expect(actions.canEdit()).toBe(false)
    expect(actions.style('fill', 'FF0000')).toBe(false)
    expect(actions.color('FF0000')).toBe(false)
    expect(actions.toggleMark('bold')).toBe(false)
    expect(actions.align('right')).toBe(false)
    expect(actions.wrap('behind')).toBe(false)
    expect(actions.order(0)).toBe(false)
    if (reason !== 'dispose')
      expect(
        [...host.querySelectorAll<HTMLButtonElement>('button')].every((button) => button.disabled),
      ).toBe(true)
    if (!editor.isDestroyed) expect(editor.getJSON()).toEqual(before)
  },
)
it('dismissed custom color choices and pending keyboard focus cannot revive palettes', async () => {
  const { host, editor, dispose } = render()
  const fill = button(host, 'Shape Fill')
  click(fill)
  const oldApply = await typeMoreColor(host, '#ff0000')
  key(fill, 'Escape')
  click(fill)
  flushSync(() => oldApply.click())
  expect(box(editor).fill).toBe('4472C4')
  key(fill, 'Escape')
  key(fill, 'ArrowDown')
  const outside = document.body.appendChild(document.createElement('button'))
  await dispose()
  outside.focus()
  await tick()
  expect(document.activeElement).toBe(outside)
})
it('shape no-op colors and invalid actions leave document and history untouched', () => {
  const { editor, actions } = render()
  const before = editor.state.doc
  expect(actions.style('fill', '4472C4')).toBe(false)
  expect(actions.style('fill', 'bad')).toBe(false)
  expect(actions.color('bad')).toBe(false)
  expect(actions.wrap('unknown')).toBe(false)
  expect(actions.order(99)).toBe(false)
  expect(editor.state.doc).toBe(before)
  expect(editor.commands.undo()).toBe(false)
})
it('shape commands recheck permission after transaction listeners run', () => {
  const { props, editor, actions } = render()
  const before = editor.getJSON()
  const revoke = () => {
    props.canEdit = false
  }
  editor.once('transaction', revoke)
  expect(actions.order(0)).toBe(false)
  expect(editor.getJSON()).toEqual(before)
})
