// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { streamCompletion } from '../src/client'
import { createAgentTransport } from '../src/agent-transport'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'FAKE_LIFECYCLE_REVIEW_KEY',
  model: 'mock',
  remember: false,
  verified: true,
}
const request = { system: 'test', messages: [{ role: 'user' as const, text: 'test' }], tools: [] }
const event = (data: unknown) =>
  `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
const callbacks = () => ({
  onDelta: vi.fn(),
  onToolCall: vi.fn(),
  onError: vi.fn(),
  onDone: vi.fn(),
  onStopReason: vi.fn(),
  onPhase: vi.fn(),
})
afterEach(async () => {
  await forgetConfiguration()
  store.get.mockReset()
  store.set.mockReset()
})

it('cancellation before the transport kickoff publishes no phase and makes no request', async () => {
  await setConfiguration(config)
  const fetch = vi.fn()
  const cb = callbacks()
  const handle = createAgentTransport({
    accessGeneration: getAgentAccess().generation,
    fetch,
  }).stream(request, cb)
  handle.cancel()
  handle.cancel()
  await Promise.resolve()
  expect(fetch).not.toHaveBeenCalled()
  expect(cb.onPhase).not.toHaveBeenCalled()
  expect(cb.onError).not.toHaveBeenCalled()
  expect(cb.onDone).toHaveBeenCalledOnce()
})

it('a stale generation fails once without fetching or publishing a phase', async () => {
  await setConfiguration(config)
  const oldGeneration = getAgentAccess().generation
  await setConfiguration({ ...config, model: 'new-model' })
  const fetch = vi.fn()
  const cb = callbacks()
  createAgentTransport({ accessGeneration: oldGeneration, fetch }).stream(request, cb)
  await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
  expect(fetch).not.toHaveBeenCalled()
  expect(cb.onPhase).not.toHaveBeenCalled()
  expect(cb.onError).toHaveBeenCalledOnce()
  expect(cb.onToolCall).not.toHaveBeenCalled()
})

it('a response resolving after cancellation has its untouched body canceled exactly once', async () => {
  await setConfiguration(config)
  let resolve!: (value: Response) => void
  const fetch = vi.fn().mockReturnValue(
    new Promise<Response>((done) => {
      resolve = done
    }),
  )
  const cb = callbacks()
  const handle = createAgentTransport({
    accessGeneration: getAgentAccess().generation,
    fetch,
  }).stream(request, cb)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  handle.cancel()
  const cancel = vi.fn()
  const response = new Response(new ReadableStream<Uint8Array>({ cancel }))
  resolve(response)
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce())
  expect(cb.onDone).toHaveBeenCalledOnce()
  expect(cb.onDelta).not.toHaveBeenCalled()
  expect(cb.onToolCall).not.toHaveBeenCalled()
  expect(cb.onStopReason).not.toHaveBeenCalled()
  expect(cb.onError).not.toHaveBeenCalled()
  expect(response.body!.locked).toBe(false)
})

it('forgetting configuration inside requesting prevents the first network call', async () => {
  await setConfiguration(config)
  const fetch = vi.fn()
  const cb = callbacks()
  cb.onPhase.mockImplementation(() => {
    void forgetConfiguration()
  })
  createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(request, cb)
  await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
  expect(fetch).not.toHaveBeenCalled()
  expect(cb.onDelta).not.toHaveBeenCalled()
  expect(cb.onError).not.toHaveBeenCalled()
})

it.each(['openai', 'anthropic'] as const)(
  'rejects a known non-string %s tool-argument fragment rather than silently dropping it',
  async (provider) => {
    const wire =
      provider === 'openai'
        ? event({
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    { index: 0, id: 'call', function: { name: 'edit', arguments: '{}' } },
                  ],
                },
              },
            ],
          }) +
          event({
            choices: [
              { index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: 123 } }] } },
            ],
          }) +
          event({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) +
          event('[DONE]')
        : event({ type: 'message_start', message: {} }) +
          event({
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'tool_use', id: 'call', name: 'edit', input: {} },
          }) +
          event({
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'input_json_delta', partial_json: 123 },
          }) +
          event({ type: 'content_block_stop', index: 0 }) +
          event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) +
          event({ type: 'message_stop' })
    const response = new Response(wire, { headers: { 'content-type': 'text/event-stream' } })
    await expect(
      streamCompletion({ ...config, provider }, request, {
        fetch: vi.fn().mockResolvedValue(response),
        onDelta: vi.fn(),
      }),
    ).rejects.toThrow()
    expect(response.body!.locked).toBe(false)
  },
)
