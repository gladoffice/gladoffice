// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import type { DocsHost } from '../src/web/host'
import { testHost } from './helpers/docs-host'
import { liveValue, runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
// jsdom lays nothing out, and a key now reads the selection, which scrolls to it
Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: () => new DOMRect(),
})

const disposals: (() => void)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.restoreAllMocks()
})

async function runtime(overrides: Partial<DocsHost> = {}, lang = liveValue<Lang>('en')) {
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: testHost(overrides),
      lang: () => lang.value,
      root: () => target,
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    dispose()
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull(), { timeout: 10_000 })
  return controller
}

it('pasting HTML that only references remote images never fetches them', async () => {
  const fetchImage = vi.fn(async () => ({ base64: 'AAAA', mime: 'image/png' }))
  const controller = await runtime({ fetchImage })
  const data = new Map([
    ['text/html', '<img src="https://images.example.com/cat.png">'],
    ['text/plain', 'https://images.example.com/cat.png'],
  ])
  const event = {
    clipboardData: { getData: (type: string) => data.get(type) ?? '', items: [] },
  } as unknown as ClipboardEvent
  let handled = false
  controller.editor.view.someProp('handlePaste', (paste) => {
    handled = paste(controller.editor.view, event, null as never) || handled
    return handled
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(handled).toBe(false)
  expect(fetchImage).not.toHaveBeenCalled()
})

it('Ctrl+Alt+F inserts a footnote without opening Find', async () => {
  const controller = await runtime()
  controller.editor.commands.insertContent('Note target')
  flushSync()
  controller.editor.view.dom.focus()
  controller.editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', {
      code: 'KeyF',
      key: 'f',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    }),
  )
  flushSync()
  expect(controller.notePrompt?.kind).toBe('footnote')
  expect(controller.showFind).toBe(false)
})

it("DATE and TIME fields use the document's language, else the Region", async () => {
  const controller = await runtime({}, liveValue<Lang>('de'))
  const now = new Date()
  // a new document names no language, and the browser's is en-US
  expect(controller.fieldValue('DATE')).toBe(now.toLocaleDateString('en-US'))
  controller.doc!.parsed.docDefaults = { ...controller.doc!.parsed.docDefaults, lang: 'fr-FR' }
  expect(controller.fieldValue('DATE')).toBe(now.toLocaleDateString('fr-FR'))
})

it('Update Fields keeps the date picture of a field', async () => {
  const { editor, updateFields } = await runtime()
  const field = editor.schema.marks.instrField!.create({ instr: 'DATE \\@ "yyyy-MM-dd"' })
  editor.view.dispatch(editor.state.tr.insert(1, editor.schema.text('2020-01-02', [field])))
  updateFields()
  expect(editor.getText()).toMatch(/^20[2-9]\d-\d\d-\d\d/)
  expect(editor.getText()).not.toContain('2020')

  const unknown = editor.schema.marks.instrField!.create({ instr: 'DATE \\@ "EEEE年O月A日"' })
  editor.view.dispatch(editor.state.tr.insert(1, editor.schema.text('二〇二〇年', [unknown])))
  updateFields()
  expect(editor.getText()).toContain('二〇二〇年')
})

it('CREATEDATE and SAVEDATE are not today', async () => {
  const controller = await runtime()
  expect(controller.fieldValue('CREATEDATE')).toBe('')
  expect(controller.fieldValue('SAVEDATE \\@ "yyyy"')).toBe('')
})

it('Docs opens and keeps its view preferences when storage is blocked', async () => {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('blocked', 'SecurityError')
    },
  })
  disposals.push(() => Object.defineProperty(window, 'localStorage', original))
  const controller = await runtime()
  controller.ribbonActions.onToggleTableGridlines()
  flushSync()
  expect(controller.tableGridlines).toBe(true)
})

it('References messages go to the status line, not a native alert', async () => {
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  const controller = await runtime()
  controller.ribbonActions.onAlert?.('No index entries')
  flushSync()
  expect(controller.status).toBe('No index entries')
  expect(alert).not.toHaveBeenCalled()
})

it('page widgets with UI text are rebuilt when the UI language changes', async () => {
  const lang = liveValue<Lang>('en')
  const controller = await runtime({}, lang)
  const before = controller.paginationContext
  lang.value = 'fr'
  flushSync()
  expect(controller.paginationContext).not.toBe(before)
})
