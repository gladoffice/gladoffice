// SPDX-License-Identifier: Apache-2.0
// The Image tab and the assistant (docs/spec/image-editor.md, AI → In the app): the tab's
// handle carries the picture agent surface, which the dock reaches through the editor's agent
// endpoint like every other editor's; availability follows the configured provider.
// In the components project: the surface's late strings are a rune module.
import { expect, it, vi } from 'vitest'
import type { EditorHandle } from '@gladoffice/platform'
import { createEditorAgentEndpoint } from '../../src/agent-endpoint'
import { createLazyPictureAgentSurface } from '@gladoffice/image-editor/agent/lazy'
import { PictureDoc } from '@gladoffice/image-editor/doc'

function pictureHandle(): EditorHandle {
  const doc = new PictureDoc(8, 8)
  const agent = createLazyPictureAgentSurface({
    doc: () => doc,
    colors: () => ({ foreground: '#000000', background: '#ffffff' }),
    readsPictures: () => false,
    selectionChanged: () => {},
    finishPending: () => {},
    undo: () => doc.undo(),
  })
  return { agent, setAi: vi.fn(), dispose: () => agent.dispose(), save: vi.fn() }
}

it('the assistant offers the image tools only for an Image tab and only with a provider', async () => {
  const send = vi.fn()
  const gate = vi.fn()
  const picture = pictureHandle()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'pic',
    handle: () => picture,
    send,
    setAvailability: gate,
  })
  // no provider yet: the dock stays closed (the gate) and the editor is told so
  endpoint.setAi(false)
  endpoint.ready()
  expect(gate).toHaveBeenLastCalledWith(false)
  expect(picture.setAi).toHaveBeenLastCalledWith(false, true)
  expect(send).toHaveBeenCalledWith({ type: 'agent-ready', sessionId: 'pic', available: true })
  // a provider whose model does not read pictures
  endpoint.setAi(true, false)
  expect(gate).toHaveBeenLastCalledWith(true)
  expect(picture.setAi).toHaveBeenLastCalledWith(true, false)
  const inspected = await picture.agent!.inspect({})
  expect(inspected.ok && inspected.value.manifest.domain).toBe('image')
  expect(inspected.ok && inspected.value.manifest.tools.map((t) => t.name)).toEqual([
    'image_read',
    'image_apply',
    'picture_search',
    'guide',
  ])
  endpoint.dispose()
  picture.dispose()

  // a tab without a picture surface (the Edit picture modal has none) offers no picture tools
  const other = createEditorAgentEndpoint({
    sessionId: 'other',
    handle: () => ({ dispose: vi.fn(), save: vi.fn() }) as EditorHandle,
    send,
    setAvailability: vi.fn(),
  })
  other.setAi(true)
  other.ready()
  expect(send).toHaveBeenLastCalledWith({
    type: 'agent-ready',
    sessionId: 'other',
    available: false,
  })
  other.dispose()
}, 60_000)
