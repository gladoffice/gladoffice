// SPDX-License-Identifier: Apache-2.0
// Pastes before the code that reads them is in (docs/spec/docs-native-clipboard.md, Loading).
import { strFromU8, unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { pasteStrings } from '@gladoffice/docs-core/i18n/strings-paste'
import { pasteCode } from '../src/renderer/paste-queue'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const { load } = pasteCode
let arrive: () => void
let fails = false
beforeEach(() => {
  fails = false
  pasteCode.now = null
  const gate = new Promise<void>((resolve) => (arrive = resolve))
  vi.spyOn(pasteCode, 'load').mockImplementation(() => gate.then(() => (fails ? null : load())))
})

async function open(text = '') {
  const { controller, key } = await nativeRetirementDocs({ early: true })
  const { editor } = controller
  if (text) editor.commands.insertContent(text)
  const said: string[] = []
  setToastEmitter((toast) => said.push(toast.text))
  const paste = (html: string, plain = 'plain', files: File[] = []) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const data: Record<string, string> = { 'text/html': html, 'text/plain': plain }
    // a browser empties the event's data once its handlers have run
    let live = true
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => (live && data[type]) || '',
        files,
        items: files.map(item),
      },
    })
    editor.view.dom.dispatchEvent(event)
    live = false
    flushSync()
    return event
  }
  const type = (typed: string) => editor.view.dispatch(editor.state.tr.insertText(typed))
  const ready = async (expected: string) => {
    arrive()
    await vi.waitFor(() => expect(editor.state.doc.textContent).toBe(expected), 5000)
    flushSync()
  }
  const saved = async (options = {}) => {
    const { bytes } = await controller.serializeDocument({ embedFonts: false, ...options })
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
    return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((match) => match[1]).join('')
  }
  return { controller, editor, key, paste, type, ready, saved, said }
}
const item = (file: File) => ({ kind: 'file', type: file.type, getAsFile: () => file })
const png = () =>
  new File(
    [
      Uint8Array.from(
        atob(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        ),
        (char) => char.charCodeAt(0),
      ),
    ],
    'a.png',
    { type: 'image/png' },
  )
/** jsdom loads no picture */
const picturesLoad = () =>
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 10
      naturalHeight = 10
      onload?: () => void
      set src(_: string) {
        setTimeout(() => this.onload?.())
      }
    },
  )
const b = (text: string) => `<b>${text}</b>`

it('an early paste is kept and lands before text typed after it, as one Undo step', async () => {
  const { editor, paste, type, ready } = await open('A')
  expect(paste(b('one')).defaultPrevented).toBe(true)
  expect(editor.state.doc.textContent).toBe('A')
  type('x')
  type('y')
  await ready('Aonexy')
  expect(editor.isActive('bold')).toBe(false)
  type('z')
  expect(editor.state.doc.textContent).toBe('Aonexyz')
  editor.commands.undo()
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('Axy')
})

it('two quick pastes undo separately once the paste handler has loaded', async () => {
  const { editor, paste } = await open()
  arrive()
  await pasteCode.load()
  paste('', 'one')
  paste('', 'two')
  expect(editor.state.doc.textContent).toBe('onetwo')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('one')
})

it('two early pastes keep their order, each its own Undo step', async () => {
  const { editor, paste, type, ready } = await open('A')
  paste(b('1'))
  paste('', '2')
  type('x')
  paste(b('3'))
  await ready('A12x3')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('A12x')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('A1x')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('Ax')
})

it('an early paste takes the place of the selection, once', async () => {
  const { editor, paste, ready } = await open('ABCD')
  editor.commands.setTextSelection({ from: 2, to: 4 })
  paste(b('1'))
  paste(b('2'))
  await ready('A12D')
})

it('text typed over the selection stays, after the paste', async () => {
  const { editor, paste, type, ready } = await open('ABCD')
  editor.commands.setTextSelection({ from: 2, to: 4 })
  paste(b('1'))
  type('x')
  await ready('A1xD')
})

it('a caret that has moved on stays where it is', async () => {
  const { editor, paste, ready, type } = await open('ABCD')
  paste(b('1'))
  editor.commands.setTextSelection(2)
  await ready('ABCD1')
  type('x')
  expect(editor.state.doc.textContent).toBe('AxBCD1')
})

it('Undo while an early paste waits undoes the last edit; the paste still lands once', async () => {
  const { editor, paste, ready } = await open('A')
  paste(b('1'))
  editor.commands.undo()
  await ready('1')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('')
})

it('a paste that waits is kept when the document turns read-only', async () => {
  const { editor, paste, ready } = await open('A')
  paste(b('1'))
  editor.setEditable(false)
  await ready('A1')
  expect(editor.view.editable).toBe(false)
})

for (const when of ['early', 'loaded'])
  it(`a Markdown paste and a picture land where they were pasted (${when})`, async () => {
    picturesLoad()
    const { editor, paste, type } = await open('ABCD EFGH')
    if (when === 'loaded') {
      arrive()
      await pasteCode.load()
    }
    editor.commands.setTextSelection({ from: 1, to: 5 })
    paste('', 'This is **important** to know.')
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    paste('', '', [png()])
    type('xy')
    editor.commands.setTextSelection({ from: 6, to: 10 })
    arrive()
    await vi.waitFor(() => expect(editor.state.doc.textContent).toContain('important'), 5000)
    const shown: string[] = []
    await vi.waitFor(() => {
      shown.length = 0
      editor.state.doc.descendants((node) => {
        if (node.isText) shown.push(node.text!)
        else if (node.attrs.imageDataUrl) shown.push('[picture]')
      })
      expect(shown).toContain('[picture]')
    }, 5000)
    expect(shown.join('')).toBe('This is important to know. EFGH[picture]xy')
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe('EFGH')
  })

it('the document is unsaved from the paste event on', async () => {
  const { controller, paste, ready } = await open()
  expect(controller.hasUnsavedChanges).toBe(false)
  paste(b('1'))
  expect(controller.hasUnsavedChanges).toBe(true)
  await ready('1')
  expect(controller.hasUnsavedChanges).toBe(true)
})

for (const options of [{}, { recovery: true }])
  it(`a save waits for the paste made before it ${JSON.stringify(options)}`, async () => {
    const { paste, saved } = await open('A')
    paste(b('rich'))
    paste('', 'This is **important**')
    const written = saved(options)
    arrive()
    expect(await written).toBe('ArichThis is important')
  })

it('an early paste does not enter another document', async () => {
  const { editor, paste } = await open('A')
  paste(b('1'))
  editor.commands.setContent({ type: 'doc', content: [{ type: 'docParagraph' }] })
  arrive()
  await pasteCode.load()
  await new Promise((resolve) => setTimeout(resolve))
  expect(editor.state.doc.textContent).toBe('')
})

it('a load that never ends holds a save for five seconds; the text is written', async () => {
  const { controller, paste, type, saved, said, editor } = await open('A')
  await saved()
  vi.mocked(pasteCode.load).mockImplementation(() => new Promise(() => {}))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    paste(b(' rich'), ' plain')
    type(' typed')
    let done = false
    const written = saved().finally(() => (done = true))
    await vi.advanceTimersByTimeAsync(4900)
    expect(done).toBe(false)
    expect(editor.state.doc.textContent).toBe('A typed')
    await vi.advanceTimersByTimeAsync(100)
    vi.useRealTimers()
    expect(await written).toBe('A plain typed')
    expect(said).toEqual(['Paste: Keep Text Only'])
    expect(controller.hasUnsavedChanges).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('a picture that is late holds one save for five seconds, is named, and still lands', async () => {
  let shown = () => {}
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 10
      naturalHeight = 10
      onload?: () => void
      set src(_: string) {
        shown = () => this.onload?.()
      }
    },
  )
  const { editor, paste, type, saved, said } = await open('A')
  arrive()
  await pasteCode.load()
  await saved()
  const pictures = () => {
    let count = 0
    editor.state.doc.descendants((node) => void (node.attrs.imageDataUrl && count++))
    return count
  }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    paste('', '', [png()])
    type('x')
    const first = saved()
    await vi.advanceTimersByTimeAsync(5000)
    vi.useRealTimers()
    expect(await first).toBe('Ax')
    await vi.waitFor(() => expect(said).toEqual([pasteStrings.en.missing]))
    // a paste of later is waited for, the late picture is not
    paste('', 'y')
    expect(await saved()).toContain('y')
    expect(pictures()).toBe(0)
    shown()
    await vi.waitFor(() => expect(pictures()).toBe(1))
  } finally {
    vi.useRealTimers()
  }
})

it('without the code a paste is its plain text, and says what is left out', async () => {
  const { paste, ready, said } = await open('A')
  fails = true
  paste('', ' text')
  await ready('A text')
  expect(said).toEqual([])
  paste(b('rich'), ' plain')
  await ready('A text plain')
  expect(said).toEqual(['Paste: Keep Text Only'])
  paste(b(' only'), '')
  await ready('A text plain only')
  paste('', '', [png()])
  await vi.waitFor(() => expect(said.at(-1)).toBe(pasteStrings.en.missing))
})

it('the code is run while idle after the open, before any paste', async () => {
  await open()
  await vi.waitFor(() => expect(pasteCode.load).toHaveBeenCalled(), 5000)
})

it(
  'early pastes among typing, undo, saves and a close lose nothing',
  { timeout: 120_000 },
  async () => {
    let seed = 20261224
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    const { controller, editor, paste, type, saved } = await open()
    const text = () => editor.state.doc.textContent
    for (let round = 0; round < 25; round++) {
      editor.commands.setContent({ type: 'doc', content: [{ type: 'docParagraph' }] })
      editor.commands.insertContent('start')
      pasteCode.now = null
      const gate = new Promise<void>((resolve) => (arrive = resolve))
      vi.mocked(pasteCode.load).mockImplementation(() => gate.then(load))
      const pasted: string[] = []
      const typed: string[] = []
      const saves: [Promise<string>, string[]][] = []
      const steps: string[] = []
      for (let step = 0; step < 8; step++) {
        const what = ['paste', 'type', 'move', 'save', 'undo', 'arrive'][random(6)]!
        steps.push(what)
        const word = `[${round}.${step}]`
        if (what === 'paste') pasted.push(word)
        if (what === 'paste') paste(random(2) ? b(word) : '', word)
        if (what === 'type') typed.push(word)
        if (what === 'type') type(word)
        // between words, so that no paste splits another
        if (what === 'move') editor.commands.setTextSelection(random(2) ? 1 : 1 + text().length)
        if (what === 'save') saves.push([saved(random(2) ? {} : { recovery: true }), [...pasted]])
        // an undo may take back a paste that is in: only those still waiting are sure to stay
        if (what === 'undo' && !pasteCode.now) editor.commands.undo()
        if (what === 'arrive') arrive()
        if (what === 'arrive') await pasteCode.load()
      }
      // what a close asks
      if (pasted.length) expect(controller.hasUnsavedChanges, steps.join()).toBe(true)
      const last = saved()
      arrive()
      expect(await last, steps.join()).toBe(text())
      for (const word of pasted) expect(text().split(word), steps.join()).toHaveLength(2)
      for (const [written, before] of saves) {
        const words = await written
        for (const word of before) expect(words, steps.join()).toContain(word)
      }
    }
  },
)
