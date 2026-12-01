// SPDX-License-Identifier: Apache-2.0
/**
 * Coverage map part a2 (Home tab): commands whose result was not yet checked end to end in
 * the real Docs root (docs/testing/coverage.md). Each test clicks the production control and
 * asserts the document, the rendered workspace or the saved package.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import JSZip from 'jszip'
import { parseDocx } from '@gladoffice/docx-engine'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { MULTILEVEL_LIBRARY } from '../src/renderer/multilevel-library'
import { stepFontSize } from '../src/renderer/font-sizes'
import { testHost } from './helpers/docs-host'

const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** The real Docs root on a blank document, with one paragraph of `text` selected. */
async function docs(text: string) {
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: {
      host: testHost(),
      lang: 'en',
      onReady: (value: DocumentController) => {
        controller = value
      },
    },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0), {
    timeout: 20_000,
  })
  const editor = controller.editor
  // outside the undo history, so undo only sees the command under test
  const paragraph = editor.schema.nodeFromJSON({
    type: 'docParagraph',
    content: [{ type: 'text', text }],
  })
  editor.view.dispatch(
    editor.state.tr
      .replaceWith(0, editor.state.doc.content.size, paragraph)
      .setMeta('addToHistory', false),
  )
  editor.commands.setTextSelection({ from: 1, to: 1 + text.length })
  flushSync()
  /** a control by its coverage id (data-command), and a value when one id has several */
  const button = (command: string, value?: string, scope: ParentNode = target) =>
    scope.querySelector<HTMLButtonElement>(
      `[data-command="${command}"]${value === undefined ? '' : `[data-value="${value}"]`}`,
    )!
  const click = async (element: HTMLElement) => {
    element.click()
    flushSync()
    await tick()
  }
  const save = async () => {
    const { bytes } = await controller.serializeDocument()
    return { parsed: await parseDocx(bytes), zip: await JSZip.loadAsync(bytes) }
  }
  return { target, controller, editor, button, click, save }
}

it('a2 Show/hide formatting marks puts the show-marks class on the document zoom and takes it off', async () => {
  const { target, button, click } = await docs('Marks')
  const zoom = () => target.querySelector('.doc-zoom')!
  expect(zoom().classList.contains('show-marks')).toBe(false)
  await click(button('home.show-marks'))
  expect(zoom().classList.contains('show-marks')).toBe(true)
  expect(button('home.show-marks').getAttribute('aria-pressed')).toBe('true')
  await click(button('home.show-marks'))
  expect(zoom().classList.contains('show-marks')).toBe(false)
})

it.each([
  ['sentence', 'hELLO wORLD. aNOTHER one', 'Hello world. Another one'],
  ['lower', 'Hello WORLD', 'hello world'],
] as const)(
  'a2 Change Case %s rewrites the selected text and undo restores it',
  async (key, text, expected) => {
    const { target, editor, button, click } = await docs(text)
    await click(target.querySelector<HTMLButtonElement>('[data-opens="home.case"]')!)
    await click(button('home.case', key))
    expect(editor.state.doc.textContent).toBe(expected)
    editor.commands.undo()
    expect(editor.state.doc.textContent).toBe(text)
  },
)

it('a2 Decrease Font Size steps the selection down one size through the ribbon button', async () => {
  const { editor, button, click } = await docs('Smaller')
  editor.commands.setMark('docTextStyle', { sizeHalfPoints: 24 })
  flushSync()
  await click(button('home.shrink-font'))
  expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(
    Math.round(stepFontSize(12, -1, 'en') * 2),
  )
  expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(22)
})

it('a2 Increase Font Size steps 11 -> 12 -> 14 pt through the ribbon button, and undo walks back to 11 pt', async () => {
  const { editor, button, click, save } = await docs('Bigger')
  // 11 pt outside the undo history, so undo only sees the two steps
  editor.view.dispatch(
    editor.state.tr
      .addMark(1, 7, editor.schema.marks.docTextStyle!.create({ sizeHalfPoints: 22 }))
      .setMeta('addToHistory', false),
  )
  flushSync()
  await tick()
  const size = () => editor.getAttributes('docTextStyle').sizeHalfPoints
  expect(size()).toBe(22)
  await click(button('home.grow-font'))
  // the first press applies at once, the next sizes in the list (stepFontSize)
  expect(size()).toBe(Math.round(stepFontSize(11, 1, 'en') * 2))
  expect(size()).toBe(24)
  await click(button('home.grow-font'))
  // a burst lands its last size after the stepper's trailing delay
  await vi.waitFor(() => expect(size()).toBe(28))
  expect(stepFontSize(12, 1, 'en')).toBe(14)
  expect(editor.state.selection.from).toBe(1)
  expect(editor.state.selection.to).toBe(7)
  const { zip } = await save()
  expect(await zip.file('word/document.xml')!.async('string')).toMatch(
    /<w:sz w:val="28"\/>(?:(?!<\/w:r>)[\s\S])*Bigger/,
  )
  // each landed size is its own undo step, as in Word: 14 -> 12 -> 11 pt
  editor.commands.undo()
  flushSync()
  expect(size()).toBe(24)
  editor.commands.undo()
  flushSync()
  expect(size()).toBe(22)
  expect(editor.state.doc.textContent).toBe('Bigger')
})

it('a2 Multilevel list gallery turns the paragraph into a list whose saved definition is the preset', async () => {
  const { target, editor, button, click, save } = await docs('Multilevel item')
  await click(target.querySelector<HTMLButtonElement>('[data-paragraph-menu="multiLib"]')!)
  // the multilevel library loads with its gallery
  const first = await vi.waitFor(() => {
    const found = button('home.multiLib')
    expect(found).not.toBeNull()
    return found
  })
  await click(first)
  const item = editor.state.doc.firstChild!
  expect(item.type.name).toBe('docListItem')
  expect(item.attrs).toMatchObject({ kind: 'ordered', ilvl: 0 })
  const numId = item.attrs.numId as string
  expect(numId).toBeTruthy()
  const { parsed } = await save()
  const listed = parsed.blocks.find((b) => b.type === 'listItem')
  expect(listed?.type === 'listItem' && listed.list?.numId).toBeTruthy()
  const savedNumId = listed?.type === 'listItem' ? listed.list!.numId : ''
  const def = parsed.numbering.get(savedNumId)!
  const preset = MULTILEVEL_LIBRARY[0]!
  for (const ilvl of [0, 1, 2])
    expect(def.levels[ilvl]).toMatchObject({
      numFmt: preset[ilvl]!.numFmt,
      lvlText: preset[ilvl]!.lvlText,
    })
  editor.commands.undo()
  expect(editor.state.doc.firstChild!.type.name).toBe('docParagraph')
})

it('a2 Define New Multilevel List writes the edited level into the saved numbering', async () => {
  const { target, editor, button, click, save } = await docs('Defined item')
  await click(target.querySelector<HTMLButtonElement>('[data-paragraph-menu="multiLib"]')!)
  await click(target.querySelector<HTMLButtonElement>('[data-opens="dialog.define-multilevel"]')!)
  const dialog = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('[role="dialog"]')
    expect(found).not.toBeNull()
    return found!
  })
  const format = dialog.querySelector<HTMLInputElement>('[data-field="lvlText"]')!
  format.value = 'Part %1:'
  format.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  await click(button('dialog.define-multilevel', undefined, dialog))
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(editor.state.doc.firstChild!.type.name).toBe('docListItem')
  const { parsed, zip } = await save()
  const listed = parsed.blocks.find((b) => b.type === 'listItem')
  const savedNumId = listed?.type === 'listItem' ? listed.list!.numId : ''
  expect(parsed.numbering.get(savedNumId)?.levels[0]?.lvlText).toBe('Part %1:')
  expect(await zip.file('word/numbering.xml')!.async('string')).toContain('w:val="Part %1:"')
})
