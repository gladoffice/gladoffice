// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { EditorContext, EditorOutputReservation, OfficeFile, Reply } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

const csv = (): OfficeFile => ({
  id: 'out',
  name: 'Export.csv',
  bytes: new TextEncoder().encode('a,b\n1,2\n'),
  mimeType: 'text/csv',
  lastModified: 1,
})
function context(): EditorContext {
  return {
    file: csv(),
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
async function open() {
  const ctx = context()
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, ctx)
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  return { ctx, host, handle, view }
}
const held = (reply: Reply<EditorOutputReservation> | undefined) => {
  expect(reply).toMatchObject({ ok: true })
  if (!reply?.ok) throw new Error('Expected a reservation')
  return reply.value
}
afterEach(() => document.body.replaceChildren())

it('Code output reservation blocks edits and saves until release', async () => {
  const { ctx, handle, view } = await open()
  const lock = held(await handle.reserveAgentOutput?.())
  expect(view.state.readOnly).toBe(true)
  expect(view.contentDOM.getAttribute('contenteditable')).toBe('false')
  view.dispatch({ changes: { from: 0, insert: 'x' } })
  flushSync()
  expect(view.state.doc.toString()).toBe('a,b\n1,2\n')
  expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
  await expect(handle.save()).rejects.toThrow(/reserved/)
  expect(await handle.reserveAgentOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  lock.release()
  lock.release()
  expect(view.state.readOnly).toBe(false)
  expect(view.contentDOM.getAttribute('contenteditable')).toBe('true')
  view.dispatch({ changes: { from: 0, insert: 'x' } })
  flushSync()
  expect(ctx.onDirty).toHaveBeenCalledWith(true)
  expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('xa,b\n1,2\n')
  handle.dispose()
})

it('Code output reservation refuses an edited document and is released on dispose', async () => {
  const edited = await open()
  edited.view.dispatch({ changes: { from: 0, insert: 'x' } })
  flushSync()
  expect(await edited.handle.reserveAgentOutput?.()).toMatchObject({
    ok: false,
    code: 'conflict',
  })
  edited.handle.dispose()

  const { handle } = await open()
  const lock = held(await handle.reserveAgentOutput?.())
  handle.dispose()
  expect(() => lock.release()).not.toThrow()
  expect(await handle.reserveAgentOutput?.()).toMatchObject({ ok: false, code: 'disposed' })
})
