// SPDX-License-Identifier: Apache-2.0
// Protocol v1 messages (docs/spec/browser-bridge.md, Protocol v1).
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  BridgeProtocolError,
  MAX_MESSAGE_BYTES,
  message,
  parseMessage,
  parseMessageText,
  replyToInvalid,
  serializeMessage,
  type BridgeMessage,
  type CallMessage,
  type ParseFailure,
} from '../src/index'

const valid: BridgeMessage[] = [
  { v: 1, type: 'hello', id: 'h1', client: { name: 'Claude Code', version: '2.1' } },
  {
    v: 1,
    type: 'hello',
    client: { name: 'GladOffice AI panel', version: '1', token: '0123456789abcdef'.repeat(2) },
  },
  {
    v: 1,
    type: 'welcome',
    id: 'h1',
    pageId: 'p1',
    app: { kind: 'web', version: '1', controlVersion: 1 },
  },
  { v: 1, type: 'denied', reason: 'declined' },
  { v: 1, type: 'list_tools', id: 'l1', session: 's1' },
  {
    v: 1,
    type: 'tools',
    id: 'l1',
    version: 1,
    tools: [
      { name: 'tabs_list', description: 'List.', inputSchema: { type: 'object' }, effect: 'read' },
      {
        name: 'tab_close',
        description: 'Close.',
        inputSchema: { type: 'object' },
        effect: 'edit',
        destructive: true,
      },
    ],
  },
  { v: 1, type: 'call', id: 'c1', tool: 'tabs_list', input: {} },
  { v: 1, type: 'result', id: 'c1', reply: { ok: true, value: { tabs: [] } } },
  { v: 1, type: 'result', id: 'c2', reply: { ok: false, code: 'forbidden', message: 'No.' } },
  { v: 1, type: 'cancel', id: 'c1' },
  { v: 1, type: 'bye', reason: 'disconnect' },
  { v: 1, type: 'pages', id: 'g1' },
  { v: 1, type: 'pages', id: 'g1', pages: [{ pageId: 'p1', title: 'GladOffice', focused: true }] },
  { v: 1, type: 'page_ready' },
  { v: 1, type: 'ext_ready' },
  { v: 1, type: 'chunk', id: 'k1', seq: 0, last: false, data: '{"v":' },
]

describe('bridge messages', () => {
  it('bridge protocol accepts every v1 message type', () => {
    for (const sample of valid) expect(parseMessage(sample)).toEqual({ ok: true, message: sample })
  })

  it('bridge protocol accepts open_check and open_status', () => {
    const check = { v: 1, type: 'open_check', id: 'o1', path: '/home/u/a.docx' }
    const status = {
      v: 1,
      type: 'open_status',
      id: 'o1',
      open: [{ pageId: 'p1', tabId: 't1', title: 'a.docx', dirty: true }],
    }
    expect(parseMessage(check)).toEqual({ ok: true, message: check })
    expect(parseMessage(status)).toEqual({ ok: true, message: status })
    expect(parseMessage({ ...status, open: [] }).ok).toBe(true)
    // the check needs an id and a path; the status an id and well-formed entries
    expect(parseMessage({ v: 1, type: 'open_check', path: '/a' }).ok).toBe(false)
    expect(parseMessage({ v: 1, type: 'open_check', id: 'o1' }).ok).toBe(false)
    expect(parseMessage({ v: 1, type: 'open_check', id: 'o1', path: '' }).ok).toBe(false)
    expect(parseMessage({ v: 1, type: 'open_status', id: 'o1' }).ok).toBe(false)
    expect(
      parseMessage({ v: 1, type: 'open_status', id: 'o1', open: [{ pageId: 'p1', tabId: 't1' }] })
        .ok,
    ).toBe(false)
  })

  it('bridge protocol accepts messages from another realm', () => {
    const foreign = runInNewContext(
      '({ v: 1, type: "call", id: "c1", tool: "tabs_list", input: {} })',
    ) as unknown
    expect(Object.getPrototypeOf(foreign)).not.toBe(Object.prototype)
    expect(parseMessage(foreign)).toMatchObject({ ok: true })
  })

  it('bridge protocol ignores unknown properties and refuses unknown types', () => {
    expect(parseMessage({ v: 1, type: 'cancel', id: 'c1', later: true }).ok).toBe(true)
    expect(parseMessage({ v: 1, type: 'eval', id: 'x' })).toMatchObject({
      ok: false,
      reason: 'invalid',
      type: 'eval',
      id: 'x',
    })
    expect(parseMessage([])).toMatchObject({ ok: false, reason: 'invalid' })
    expect(parseMessage(null)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('bridge protocol refuses malformed fields', () => {
    const bad: unknown[] = [
      { v: 1, type: 'hello', client: { name: '', version: '1' } },
      { v: 1, type: 'hello', client: { name: 'a\u0007b', version: '1' } },
      { v: 1, type: 'hello', client: { name: 'x'.repeat(65), version: '1' } },
      { v: 1, type: 'hello', client: { name: 'A', version: '1', token: '' } },
      { v: 1, type: 'hello', client: { name: 'A', version: '1', token: 'x'.repeat(129) } },
      { v: 1, type: 'hello', client: { name: 'A', version: '1', token: 'a\nb' } },
      { v: 1, type: 'hello', client: { name: 'A', version: '1', token: 7 } },
      { v: 1, type: 'welcome', app: { kind: 'phone', version: '1', controlVersion: 1 } },
      { v: 1, type: 'welcome', app: { kind: 'web', version: '1', controlVersion: 0 } },
      { v: 1, type: 'call', tool: 'tabs_list', input: {} },
      { v: 1, type: 'call', id: 'c1', tool: '', input: {} },
      { v: 1, type: 'call', id: 'c1', tool: 'undo', input: [] },
      { v: 1, type: 'call', id: 'x'.repeat(129), tool: 'undo', input: {} },
      { v: 1, type: 'result', id: 'c1', reply: { ok: false, code: 'oops', message: 'x' } },
      { v: 1, type: 'result', id: 'c1', reply: { ok: true } },
      { v: 1, type: 'tools', version: 1, tools: [{ name: 'a' }] },
      {
        v: 1,
        type: 'tools',
        version: 1,
        tools: [
          { name: 'a', description: '', inputSchema: {}, effect: 'edit', destructive: 'yes' },
        ],
      },
      { v: 1, type: 'pages', pages: [{ pageId: 'p', title: 't' }] },
      { v: 1, type: 'chunk', id: 'k', seq: -1, last: true, data: '' },
      { v: 1, type: 'bye' },
      { v: 1, type: 'cancel', id: 'c1', session: 7 },
    ]
    for (const value of bad)
      expect(parseMessage(value)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('bridge protocol refuses another version and answers it with bye', () => {
    const failure = parseMessage({ v: 2, type: 'hello', session: 's9' }) as ParseFailure
    expect(failure).toMatchObject({ ok: false, reason: 'unsupported-version', session: 's9' })
    expect(replyToInvalid(failure)).toEqual({
      v: 1,
      type: 'bye',
      reason: 'unsupported-version',
      session: 's9',
    })
  })

  it('bridge protocol answers a malformed call with an invalid result', () => {
    const failure = parseMessage({ v: 1, type: 'call', id: 'c7', tool: 'undo', input: 3 })
    expect(failure.ok).toBe(false)
    expect(replyToInvalid(failure as ParseFailure)).toEqual({
      v: 1,
      type: 'result',
      id: 'c7',
      reply: { ok: false, code: 'invalid', message: 'call input must be an object.' },
    })
    expect(replyToInvalid(parseMessage({ v: 1, type: 'cancel' }) as ParseFailure)).toBeUndefined()
  })

  it('bridge protocol refuses an oversize message on both sides', () => {
    const big = message<CallMessage>({
      type: 'call',
      id: 'c1',
      tool: 'file_open',
      input: { name: 'a.docx', bytesBase64: 'A'.repeat(200) },
    })
    expect(() => serializeMessage(big, 100)).toThrow(BridgeProtocolError)
    expect(parseMessageText(JSON.stringify(big), 100)).toMatchObject({
      ok: false,
      reason: 'too-large',
    })
    expect(parseMessageText(JSON.stringify(big)).ok).toBe(true)
    expect(parseMessageText('{"v":1,')).toMatchObject({ ok: false, reason: 'invalid' })
    expect(MAX_MESSAGE_BYTES).toBe(96 * 1024 * 1024)
  })
})
