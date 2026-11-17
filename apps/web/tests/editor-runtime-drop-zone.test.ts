// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

const state = vi.hoisted(() => ({ context: undefined as EditorContext | undefined }))
// the module editor-runtime.ts loads for a PDF tab
vi.mock('@gladoffice/pdf/web', () => ({
  mountEditor: async (_root: HTMLElement, context: EditorContext) => {
    state.context = context
    return { save: vi.fn(), dispose: vi.fn() }
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

/** A file drop on `target`, as the browser fires it. */
function drop(target: Element, files: { name: string; type: string }[] = []): Event {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    // plain objects, not File: the test's channel is node's, which cannot clone jsdom files
    value: { types: ['Files'], files },
  })
  target.dispatchEvent(event)
  return event
}

it('the island runtime leaves a drop on a file drop zone to the zone, a typed zone only its types', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML =
    '<div id="editor-root"></div><div data-file-drop><span id="inside">zone</span></div><p id="outside">page</p>' +
    '<div data-file-drop="image/png image/jpeg"><span id="pictures">page of a document</span></div>'
  const channel = new MessageChannel()
  const messages: { type: string }[] = []
  channel.port1.on('message', (value) => messages.push(value))
  try {
    await import('../src/editor-runtime')
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: location.origin,
        source: window.parent,
        ports: [channel.port2 as unknown as MessagePort],
        data: {
          type: 'initialize',
          kind: 'pdf',
          theme: 'light',
          lang: 'en',
          ai: false,
          agentSessionId: 's',
          sources: [
            {
              id: 'a',
              name: 'a.png',
              bytes: new Uint8Array([1]),
              mimeType: 'image/png',
              lastModified: 1,
            },
          ],
        },
      }),
    )
    await vi.waitFor(() => expect(state.context).toBeDefined())
    // the context carries Home's dropped files and the Office converter
    expect(state.context!.sources?.map((file) => file.name)).toEqual(['a.png'])
    expect(typeof state.context!.convertToPdf).toBe('function')

    const zoneHeard = vi.fn()
    document.querySelector('[data-file-drop]')!.addEventListener('drop', zoneHeard)
    const onZone = drop(document.querySelector('#inside')!)
    expect(zoneHeard).toHaveBeenCalledOnce()
    expect(onZone.defaultPrevented).toBe(false)

    const elsewhere = drop(document.querySelector('#outside')!)
    expect(elsewhere.defaultPrevented).toBe(true)
    await vi.waitFor(() =>
      expect(messages.filter((message) => message.type === 'dropped-files')).toHaveLength(1),
    )
    expect(zoneHeard).toHaveBeenCalledOnce()

    // a zone that names types takes only drops of those types; any other file opens as before
    const png = { name: 'photo.png', type: 'image/png' }
    const picture = drop(document.querySelector('#pictures')!, [png])
    expect(picture.defaultPrevented).toBe(false)
    const docx = {
      name: 'report.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }
    const mixed = drop(document.querySelector('#pictures')!, [png, docx])
    expect(mixed.defaultPrevented).toBe(true)
    await vi.waitFor(() =>
      expect(messages.filter((message) => message.type === 'dropped-files')).toHaveLength(2),
    )
    // the shell gets the dropped files themselves, to open each in its own tab
    const dropped = messages.filter((message) => message.type === 'dropped-files') as unknown as {
      files: { name: string }[]
    }[]
    expect(dropped[1]!.files.map((file) => file.name)).toEqual(['photo.png', 'report.docx'])
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
