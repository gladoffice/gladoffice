// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import { isInputError } from '@gladoffice/platform/error-report'
import { createEditorFileBridge } from '../src/editor-file-bridge'

const file = {
  id: 'export',
  name: 'result.txt',
  bytes: new Uint8Array([65]),
  mimeType: 'text/plain',
  lastModified: 1,
}
it('runtime disposal settles pending exports and rejects late output requests', async () => {
  const channel = new MessageChannel()
  const sent: unknown[] = []
  const bridge = createEditorFileBridge({
    kind: 'docs',
    send: (message) => {
      sent.push(message)
      channel.port1.postMessage(message)
    },
  })
  channel.port1.on('message', (value) => bridge.receive(value))
  try {
    const arrival = new Promise<{ requestId: string }>((resolve) =>
      channel.port2.once('message', resolve),
    )
    const pending = bridge.exportFile(file)
    const request = await arrival
    bridge.dispose()
    expect(await pending).toBe(false)
    expect(await bridge.exportFile(file)).toBe(false)
    bridge.openNew(file)
    channel.port2.postMessage({ type: 'exported', requestId: request.requestId, outcome: 'saved' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toHaveLength(1)
  } finally {
    bridge.dispose()
    channel.port1.close()
    channel.port2.close()
  }
})
it('replacement mounts cannot consume old export acknowledgements', async () => {
  const send = vi.fn()
  const old = createEditorFileBridge({ kind: 'docs', send })
  const pending = old.exportFile(file)
  const oldId = send.mock.calls[0][0].requestId
  old.dispose()
  const current = createEditorFileBridge({ kind: 'docs', send })
  const next = current.exportFile(file)
  const nextId = send.mock.calls[1][0].requestId
  expect(await pending).toBe(false)
  current.receive({ type: 'exported', requestId: oldId, outcome: 'saved' })
  current.receive({ type: 'exported', requestId: nextId, outcome: 'canceled' })
  expect(await next).toBe(false)
  expect(await old.exportFile(file)).toBe(false)
  expect(send).toHaveBeenCalledTimes(2)
})
it('live export acknowledgements retain success cancellation and failure semantics', async () => {
  const send = vi.fn()
  const bridge = createEditorFileBridge({ kind: 'docs', send })
  const saved = bridge.exportFile(file),
    canceled = bridge.exportFile(file),
    failed = bridge.exportFile(file)
  const failure = expect(failed).rejects.toThrow('Export failed')
  bridge.receive({ type: 'exported', requestId: send.mock.calls[0][0].requestId, outcome: 'saved' })
  bridge.receive({
    type: 'exported',
    requestId: send.mock.calls[1][0].requestId,
    outcome: 'canceled',
  })
  bridge.receive({
    type: 'exported',
    requestId: send.mock.calls[2][0].requestId,
    outcome: 'failed',
    message: 'Export failed',
  })
  expect(await saved).toBe(true)
  expect(await canceled).toBe(false)
  await failure
  expect(isInputError(await failed.catch((error: unknown) => error))).toBe(false)
})
it("an export refused for its file name reaches the frame as the user's input", async () => {
  const send = vi.fn()
  const bridge = createEditorFileBridge({ kind: 'slides', send })
  const refused = bridge.exportFile(file).catch((error: unknown) => error)
  bridge.receive({
    type: 'exported',
    requestId: send.mock.calls[0][0].requestId,
    outcome: 'failed',
    message: 'Choose a file name ending in .webm.',
    input: true,
  })
  const error = await refused
  expect((error as Error).message).toBe('Choose a file name ending in .webm.')
  expect(isInputError(error)).toBe(true)
})
it('an AI output opens in the background, a user copy in front', () => {
  const send = vi.fn()
  const bridge = createEditorFileBridge({ kind: 'sheets', send })
  bridge.openNew(file, { background: true })
  bridge.openNew(file)
  expect(send.mock.calls.map(([message]) => message)).toEqual([
    { type: 'new-document', kind: 'sheets', file, background: true },
    { type: 'new-document', kind: 'sheets', file },
  ])
})
it("a frame's question is the shell's dialog: the answer comes back, a closed frame says no", async () => {
  const send = vi.fn()
  const bridge = createEditorFileBridge({ kind: 'docs', send })
  const yes = bridge.ask('Link to the previous section?')
  const note = bridge.ask('Report', true, 'Conversion report')
  expect(send.mock.calls[0][0]).toMatchObject({
    type: 'confirm',
    message: 'Link to the previous section?',
  })
  expect(send.mock.calls[1][0]).toMatchObject({
    type: 'confirm',
    message: 'Report',
    alone: true,
    title: 'Conversion report',
  })
  // a question whose go-on button says what happens (font-embedding.md, 10: Continue)
  void bridge.ask('Fonts will be replaced', false, 'Export', 'Continue', ['Foo Sans'])
  expect(send.mock.calls[2][0]).toMatchObject({
    title: 'Export',
    button: 'Continue',
    fonts: ['Foo Sans'],
  })
  expect(send.mock.calls[2][0]).not.toHaveProperty('alone')
  bridge.receive({ type: 'confirmed', requestId: send.mock.calls[0][0].requestId, yes: true })
  expect(await yes).toBe(true)
  bridge.dispose()
  expect(await note).toBe(false)
})
