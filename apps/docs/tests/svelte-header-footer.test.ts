// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { PAGE_MARK, TOTAL_PAGES_MARK, type HeaderFooter } from '@gladoffice/docx-engine'
import { makeGapHfEl } from '@gladoffice/docs-core/editor/hf-dom'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import HeaderFooterView from '../src/web-svelte/HeaderFooter.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { HeaderFooterProps } from '../src/renderer/header-footer-ui'
vi.mock('react', () => {
  throw new Error('Svelte header/footer must not import React')
})
const disposers: (() => Promise<void>)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 7 }),
  } as unknown as CanvasRenderingContext2D)
})
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})
const rich: HeaderFooter = {
  text: '',
  pageNumber: true,
  paras: [
    { runs: [], cells: [{ paras: [[{ text: 'Logo table', bold: true }]], widthTwips: 1440 }] },
    {
      align: 'right',
      tabStops: [{ pos: 4680, val: 'right' }],
      runs: [
        { text: 'Report', bold: true },
        { text: `\tPage ${PAGE_MARK} of ${TOTAL_PAGES_MARK}` },
      ],
    },
    { align: 'center', runs: [{ text: 'Last', color: 'FF0000' }] },
  ],
}
function setup(extra: Partial<HeaderFooterProps> = {}, parent: HTMLElement = document.body) {
  const target = parent.appendChild(document.createElement('div'))
  if (parent === document.body) target.className = 'app'
  const onCommit = vi.fn(),
    onEditingChange = vi.fn()
  const props = createComponentProps<HeaderFooterProps>({
    lang: 'en',
    kind: 'header',
    value: rich,
    pageNo: 'iii',
    pageTotal: 9,
    ownerKey: 'document-1/header/default',
    onCommit,
    onEditingChange,
    ...extra,
  })
  const component = flushSync(() => mount(HeaderFooterView, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  const open = () => {
    target.querySelector('.page-hf')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    return onEditingChange.mock.calls.filter((call) => call[0]).at(-1)![1] as HfEditorHandle
  }
  return { target, props, onCommit, onEditingChange, open, dispose }
}
it('renders rich strip content through the shared DOM renderer without React', () => {
  const { target, props } = setup({ readOnly: true })
  const strip = target.querySelector('.page-hf')!
  expect(strip.textContent).toContain('Logo tableReportPage iii of 9Last')
  expect(strip.querySelector('.page-hf-cell')).not.toBeNull()
  expect(strip.getAttribute('data-tip')).toBeNull()
  strip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  flushSync()
  expect(target.querySelector('.page-hf-editor')).toBeNull()
  flushSync(() => {
    props.value = { text: 'Other owner' }
  })
  expect(strip.textContent).toBe('Other owner')
})
it('renders page fields, tables, drawings and geometry exactly as the shared renderer', () => {
  const images = [
    { dataUrl: 'data:image/png;base64,AA==', widthPx: 32, heightPx: 16, align: 'right' as const },
    {
      dataUrl: 'data:image/png;base64,AQ==',
      floating: true,
      anchorPara: 1,
      posVRel: 'paragraph' as const,
      posXPx: 100,
      posYPx: 36,
      widthPx: 10,
      heightPx: 10,
    },
  ]
  const value: HeaderFooter = {
    ...rich,
    paras: [
      ...rich.paras!,
      {
        box: { id: 1, posXPx: 180, posYPx: 48, widthPx: 80, heightPx: 40 },
        runs: [{ text: 'Floating textbox' }],
      },
    ],
  }
  const { target, props } = setup({
    value,
    images,
    style: { left: 12, width: 420 },
    boxGeom: {
      pageW: 600,
      pageH: 800,
      marginLeft: 72,
      marginRight: 72,
      marginTop: 72,
      marginBottom: 72,
      headerStripTop: 36,
      footerDist: 36,
    },
  })
  const reference = makeGapHfEl({
    kind: props.kind,
    value: props.value,
    images: props.images,
    pageNo: props.pageNo!,
    pageTotal: props.pageTotal!,
    geom: props.boxGeom,
  })
  const strip = target.querySelector<HTMLElement>('.page-hf')!
  const content = strip.querySelector('[data-hf-content]')!
  expect(content.innerHTML).toBe(reference.innerHTML)
  expect(strip.style.left).toBe('12px')
  expect(strip.style.width).toBe('420px')
  expect(strip.querySelector('img')?.getAttribute('draggable')).toBe('false')
  expect(strip.classList.contains('page-hf-has-boxes')).toBe(true)
  expect(strip.querySelector('.page-hf-textbox')).not.toBeNull()
  expect(strip.querySelectorAll('img')).toHaveLength(2)
  flushSync(() => {
    props.value = { text: '', paras: [{ box: { id: 2 }, runs: [{ text: 'Unpositioned box' }] }] }
  })
  expect(strip.classList.contains('page-hf-has-boxes')).toBe(true)
  expect(strip.textContent).toContain('Unpositioned box')
})
it('a header strip with only in-front text boxes keeps its stacking above the page', () => {
  const boxGeom = {
    pageW: 600,
    pageH: 800,
    marginLeft: 72,
    marginRight: 72,
    marginTop: 72,
    marginBottom: 72,
    headerStripTop: 36,
    footerDist: 36,
  }
  const header = (behind: boolean): HeaderFooter => ({
    ...rich,
    paras: [
      ...rich.paras!,
      {
        boxAnchored: true,
        box: { id: 1, anchorPara: 0, posVRel: 'paragraph', posYPx: 4, wrap: 'none', behind },
        runs: [{ text: 'Student and Date' }],
      },
    ],
  })
  const { target, props } = setup({ value: header(false), boxGeom })
  const canvasStrip = target.querySelector('.page-hf')!
  const gapStrip = () =>
    makeGapHfEl({ kind: 'header', value: props.value, pageNo: 2, pageTotal: 9, geom: boxGeom })

  for (const strip of [canvasStrip, gapStrip()]) {
    expect(strip.querySelector('.page-hf-row .page-hf-textbox')?.textContent).toBe(
      'Student and Date',
    )
    expect(strip.classList.contains('page-hf-has-boxes')).toBe(true)
    expect(strip.classList.contains('page-hf-has-behind-boxes')).toBe(false)
  }

  flushSync(() => {
    props.value = header(true)
  })
  for (const strip of [canvasStrip, gapStrip()]) {
    expect(strip.classList.contains('page-hf-has-boxes')).toBe(true)
    expect(strip.classList.contains('page-hf-has-behind-boxes')).toBe(true)
  }
})
it('edits rich content with the active core subeditor and commits once on exit', () => {
  const { target, onCommit, onEditingChange, open } = setup()
  const handle = open()
  handle.editor.view.focus()
  expect(getActiveSubEditor()).toBe(handle.editor)
  expect(
    [...target.querySelectorAll('.hf-field')].map((n) => n.getAttribute('data-hf-num')),
  ).toEqual(['iii', '9'])
  handle.editor.commands.setTextSelection(handle.editor.state.doc.content.size - 1)
  handle.editor.chain().setMark('bold').insertContent(' tail').run()
  handle.exit()
  flushSync()
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit.mock.calls[0][0].paras[0].cells).toEqual(rich.paras![0].cells)
  expect(onCommit.mock.calls[0][0].paras[2].runs.at(-1)).toMatchObject({
    text: ' tail',
    bold: true,
  })
  expect(onEditingChange).toHaveBeenLastCalledWith(false, null)
  expect(getActiveSubEditor()).toBeNull()
  expect(handle.editor.isDestroyed).toBe(true)
})
it('preserves the editor, selection and draft across all 21 live languages', () => {
  const { target, props, onCommit, onEditingChange, open } = setup({
    linked: true,
    sectionLabel: 'Header -Section 2-',
  })
  const handle = open()
  handle.editor.view.focus()
  handle.editor.commands.insertContent('Draft')
  const pm = target.querySelector('.page-hf-editor')!,
    selection = handle.editor.state.selection.from
  for (const code of LANGS) {
    flushSync(() => {
      props.lang = code
      props.value = { ...rich }
    })
    expect(target.querySelector('.page-hf-editor')).toBe(pm)
    expect(handle.editor.state.selection.from).toBe(selection)
    expect(handle.editor.getText()).toContain('Draft')
    expect(target.querySelector('.page-hf-tags')?.textContent).toContain(
      translate(code, 'appHfSameAsPrevious'),
    )
    expect(document.activeElement).toBe(pm)
  }
  expect(onEditingChange).toHaveBeenCalledTimes(1)
  expect(onCommit).not.toHaveBeenCalled()
})
it('keeps the subeditor active while a ribbon control owns focus', async () => {
  const { target, open } = setup()
  const handle = open()
  handle.editor.view.focus()
  const ribbon = target.appendChild(document.createElement('div'))
  ribbon.className = 'ribbon'
  const button = ribbon.appendChild(document.createElement('button'))
  button.focus()
  await tick()
  expect(handle.editor.isDestroyed).toBe(false)
  expect(getActiveSubEditor()).toBe(handle.editor)
  handle.editor.commands.insertContent('From ribbon')
  expect(handle.editor.getText()).toContain('From ribbon')
})
it('discards drafts on permission loss, ownership change and disposal', async () => {
  for (const reason of ['permission', 'owner', 'dispose']) {
    const { props, open, onCommit, onEditingChange, dispose } = setup()
    const handle = open()
    handle.editor.commands.insertContent('Unsaved')
    if (reason === 'permission')
      flushSync(() => {
        props.readOnly = true
      })
    else if (reason === 'owner')
      flushSync(() => {
        props.ownerKey = 'document-2/header/default'
      })
    else await dispose()
    expect(handle.editor.isDestroyed).toBe(true)
    expect(onCommit).not.toHaveBeenCalled()
    expect(onEditingChange.mock.calls.filter((call) => !call[0])).toHaveLength(1)
    handle.exit()
    expect(onCommit).not.toHaveBeenCalled()
  }
})
it('does not reopen a discarded session for an already consumed edit request', () => {
  const { target, props, onEditingChange } = setup({ editRequest: 1 })
  expect(onEditingChange).toHaveBeenCalledTimes(1)
  flushSync(() => {
    props.readOnly = true
  })
  flushSync(() => {
    props.readOnly = false
    props.ownerKey = 'new-owner'
  })
  expect(target.querySelector('.page-hf-editor')).toBeNull()
  flushSync(() => {
    props.editRequest = 2
  })
  expect(target.querySelector('.page-hf-editor')).not.toBeNull()
  expect(onEditingChange.mock.calls.filter((call) => call[0])).toHaveLength(2)
})
it('commits Escape once and ignores Escape during composition', async () => {
  const { target, onCommit, open } = setup()
  const handle = open()
  handle.editor.commands.insertContent('Draft')
  const pm = target.querySelector('.page-hf-editor')!
  pm.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
  )
  await tick()
  expect(handle.editor.isDestroyed).toBe(false)
  pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await tick()
  flushSync()
  expect(handle.editor.isDestroyed).toBe(true)
  expect(onCommit).toHaveBeenCalledTimes(1)
})
it('commits a shared save event once and removes its listener on disposal', async () => {
  const { open, onCommit, dispose } = setup()
  const handle = open()
  handle.editor.commands.insertContent('Saved')
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
  flushSync()
  expect(onCommit).toHaveBeenCalledTimes(1)
  await dispose()
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
  expect(onCommit).toHaveBeenCalledTimes(1)
})

it('hands the active session to the next strip before announcing its handle', () => {
  const app = document.body.appendChild(document.createElement('div'))
  app.className = 'app'
  const changes: string[] = []
  const first = setup({}, app),
    second = setup({ kind: 'footer' }, app)
  first.onEditingChange.mockImplementation((editing) => changes.push(`header:${editing}`))
  second.onEditingChange.mockImplementation((editing) => changes.push(`footer:${editing}`))
  const old = first.open()
  old.editor.view.focus()
  old.editor.commands.insertContent('Draft')
  const next = second.open()
  next.editor.view.focus()
  expect(changes).toEqual(['header:true', 'header:false', 'footer:true'])
  expect(first.onCommit).toHaveBeenCalledTimes(1)
  expect(old.editor.isDestroyed).toBe(true)
  old.exit()
  flushSync()
  expect(getActiveSubEditor()).toBe(next.editor)
  expect(second.target.querySelector('.page-hf-editor')).not.toBeNull()
  expect(changes).toHaveLength(3)
})

it('Original view draws a header run with a tracked format change in its previous formatting', () => {
  const revised: HeaderFooter = {
    text: 'Revised',
    paras: [
      {
        runs: [
          {
            text: 'Revised',
            bold: true,
            color: 'FF0000',
            sizeHalfPoints: 28,
            rPrChange: { author: 'A', old: { italic: true } },
          },
        ],
      },
    ],
  }
  const { target, props } = setup({ value: revised, readOnly: true })
  const span = () =>
    [...target.querySelectorAll<HTMLElement>('.page-hf span')].find(
      (node) => node.textContent === 'Revised',
    )!
  expect(span().style.fontWeight).toBe('600')
  expect(span().style.fontSize).toBe('14pt')
  flushSync(() => {
    props.original = true
  })
  // what the old run properties do not name falls back to the paragraph's own value
  expect(span().style.fontWeight).toBe('')
  expect(span().style.fontStyle).toBe('italic')
  expect(span().style.color).toBe('')
  expect(span().style.fontSize).toBe('')
  flushSync(() => {
    props.original = false
  })
  expect(span().style.fontWeight).toBe('600')
})
