// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { bindDocsHost, docsHost } from '../src/host'
import { executeTool } from '../src/ai/tools'
import { createFilesSkill } from '../src/ai/files-skill'

const editors: Editor[] = []
function editor() {
  const instance = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editors.push(instance)
  return instance
}
afterEach(() => editors.splice(0).forEach((instance) => instance.destroy()))

const request = {
  id: 'create',
  name: 'create_document',
  input: { type: 'md', title: 'Note', content: '# Note' },
}
const numIds = { bullet: null, ordered: null }

it('Docs hosts remain isolated across editor instances', async () => {
  const a = editor()
  const b = editor()
  const first = vi.fn(async () => ({ ok: true, path: 'first.md' }))
  const second = vi.fn(async () => ({ ok: true, path: 'second.md' }))
  const dispose = bindDocsHost(a, { createDocument: first })
  bindDocsHost(b, { createDocument: second })
  expect((await executeTool(a, request, numIds)).output).toContain('first.md')
  expect((await executeTool(b, request, numIds)).output).toContain('second.md')
  dispose()
  const unavailable = await executeTool(a, request, numIds)
  expect(unavailable.isError).toBe(true)
  expect(unavailable.output).toContain('createDocument')
  expect((await executeTool(b, request, numIds)).output).toContain('second.md')
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledTimes(2)
})

it('disposing an old host binding leaves its replacement active', async () => {
  const instance = editor()
  const dispose = bindDocsHost(instance, {
    createDocument: async () => ({ ok: true, path: 'old.md' }),
  })
  bindDocsHost(instance, { createDocument: async () => ({ ok: true, path: 'new.md' }) })
  dispose()
  expect((await executeTool(instance, request, numIds)).output).toContain('new.md')
})

it('attachment skills use their injected reader without a desktop global', async () => {
  const readAttachment = vi.fn(async () => ({ ok: true, offset: 0, totalChars: 5, text: 'hello' }))
  const skill = createFilesSkill(
    () => [{ path: 'attachment-1', name: 'note.txt', ext: 'txt', sizeBytes: 5 }],
    { readAttachment },
  )
  const result = await skill.executeTool({
    id: 'read',
    name: 'read_attachment',
    input: { index: 0 },
  })
  expect(result.isError).toBeFalsy()
  expect(result.output).toContain('hello')
  expect(readAttachment).toHaveBeenCalledWith('attachment-1', 0, 24_000)
})

it('destroying an editor releases its host without affecting another editor', () => {
  const first = editor()
  const second = editor()
  const host = { createDocument: async () => ({ ok: true }) }
  bindDocsHost(first, host)
  bindDocsHost(second, host)
  first.destroy()
  expect(docsHost(first)).toEqual({})
  expect(docsHost(second)).toBe(host)
})

function selectPicture(instance: Editor) {
  instance.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: { blockType: 'image', imageDataUrl: 'data:image/png;base64,AA==' },
      },
    ],
  })
  instance.commands.setNodeSelection(0)
}

function imageClipboardEvent(instance: Editor, kind: 'copy' | 'cut') {
  const event = Object.assign(new Event(kind, { cancelable: true }), { clipboardData: null })
  const plugin = instance.state.plugins.find(
    (p) => p.props.handleDOMEvents?.copy && p.props.handleDOMEvents?.cut,
  )!
  const handled = plugin.props.handleDOMEvents![kind]!.call(plugin, instance.view, event)
  return { event, handled }
}

it('image copy keeps the HTML fallback when its host has no clipboard capability', () => {
  const instance = editor()
  selectPicture(instance)
  const { event, handled } = imageClipboardEvent(instance, 'copy')
  expect(handled).toBe(false)
  expect(event.defaultPrevented).toBe(false)
  expect(instance.state.doc.firstChild?.type.name).toBe('docProtected')
})

it('cut removes the selected picture only after its own host confirms the write', async () => {
  const first = editor()
  const second = editor()
  selectPicture(first)
  selectPicture(second)
  const refused = vi.fn(async () => false)
  const accepted = vi.fn(async () => true)
  bindDocsHost(first, { copyImageToClipboard: refused })
  bindDocsHost(second, { copyImageToClipboard: accepted })
  expect(imageClipboardEvent(first, 'cut').event.defaultPrevented).toBe(true)
  expect(imageClipboardEvent(second, 'cut').event.defaultPrevented).toBe(true)
  expect(second.state.doc.firstChild?.type.name).toBe('docProtected')
  await Promise.resolve()
  expect(first.state.doc.firstChild?.type.name).toBe('docProtected')
  expect(second.state.doc.firstChild?.type.name).not.toBe('docProtected')
  expect(refused).toHaveBeenCalledTimes(1)
  expect(accepted).toHaveBeenCalledWith('data:image/png;base64,AA==', expect.any(String))
})
