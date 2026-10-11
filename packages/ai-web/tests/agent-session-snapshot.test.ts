// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import {
  createAgentSession,
  type AgentSession,
  type AgentSessionSnapshot,
} from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { config, editor, response } from './agent-session-fixtures'

vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`

async function streamWithImage(deltas: number) {
  await setConfiguration(config)
  const body =
    Array.from({ length: deltas }, (_, i) =>
      event({ choices: [{ index: 0, delta: { content: `w${i} ` } }] }),
    ).join('') +
    event({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
    'data: [DONE]\n\n'
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
    .mockResolvedValue(response('x'))
  const state = editor()
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  const first: AgentSessionSnapshot[] = []
  const second: AgentSessionSnapshot[] = []
  session.subscribe((snapshot) => first.push(snapshot))
  session.subscribe((snapshot) => second.push(snapshot))
  const base64 = 'A'.repeat(1_000_000)
  const result = await session.send({
    text: 'Describe',
    attachments: [{ id: 'img', image: { mime: 'image/png', base64 } }],
  })
  return { session, result, first, second }
}

const imageOf = (snapshot: AgentSessionSnapshot) => {
  for (const message of snapshot.messages)
    if (message.role === 'user' && message.images?.length) return message.images[0]
  return undefined
}

it('streamed deltas share one frozen copy of attached images instead of cloning per token', async () => {
  const { result, first, second } = await streamWithImage(200)
  expect(result.outcome).toBe('finished')
  const withImage = first.filter((snapshot) => imageOf(snapshot))
  expect(withImage.length).toBeGreaterThan(200)
  const image = imageOf(withImage[0]!)!
  // Every notification after the image entered the transcript reuses the same frozen copy.
  for (const snapshot of withImage) expect(imageOf(snapshot)).toBe(image)
  expect(Object.isFrozen(image)).toBe(true)
  // After their own initial snapshots, both listeners receive the same read-only object.
  expect(second).toHaveLength(first.length)
  first.slice(1).forEach((snapshot, index) => expect(second[index + 1]).toBe(snapshot))
})

it('listeners cannot change session state or what other listeners see', async () => {
  const { session, first, second } = await streamWithImage(3)
  const snapshot = first.at(-1)!
  expect(Object.isFrozen(snapshot)).toBe(true)
  expect(Object.isFrozen(snapshot.messages)).toBe(true)
  expect(Object.isFrozen(snapshot.messages[0])).toBe(true)
  expect(Object.isFrozen(snapshot.access)).toBe(true)
  expect(() => (snapshot.messages as unknown[]).push({ role: 'user', text: 'forged' })).toThrow()
  expect(() => {
    ;(snapshot.messages[0] as { text: string }).text = 'forged'
  }).toThrow()
  expect(() => {
    ;(snapshot as { status: string }).status = 'idle'
  }).toThrow()
  expect(JSON.stringify(session.snapshot.messages)).not.toContain('forged')
  expect(JSON.stringify(second.at(-1)!.messages)).not.toContain('forged')
  expect(session.snapshot.messages).toEqual(snapshot.messages)
})
