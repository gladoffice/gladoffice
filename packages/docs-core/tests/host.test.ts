// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { bindDocsHost, docsHost, hostCapability } from '../src/host'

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

const image = (name: string) => async () => ({ base64: name, mime: 'image/png' })

it('Docs hosts remain isolated across editor instances', async () => {
  const a = editor()
  const b = editor()
  const dispose = bindDocsHost(a, { fetchImage: image('first') })
  bindDocsHost(b, { fetchImage: image('second') })
  expect(await hostCapability(a, 'fetchImage')('x')).toMatchObject({ base64: 'first' })
  expect(await hostCapability(b, 'fetchImage')('x')).toMatchObject({ base64: 'second' })
  dispose()
  expect(() => hostCapability(a, 'fetchImage')).toThrow('fetchImage')
  expect(await hostCapability(b, 'fetchImage')('x')).toMatchObject({ base64: 'second' })
})

it('disposing an old host binding leaves its replacement active', async () => {
  const instance = editor()
  const dispose = bindDocsHost(instance, { fetchImage: image('old') })
  bindDocsHost(instance, { fetchImage: image('new') })
  dispose()
  expect(await hostCapability(instance, 'fetchImage')('x')).toMatchObject({ base64: 'new' })
})

it('destroying an editor releases its host without affecting another editor', () => {
  const first = editor()
  const second = editor()
  const host = { fetchImage: image('shared') }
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
