// SPDX-License-Identifier: Apache-2.0
// Mocked AI providers for the shell agent dock: nothing leaves the machine.
import { expect, type Page } from '@playwright/test'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'

const ANTHROPIC = 'https://api.anthropic.com/v1/messages'

/** One Anthropic server-sent event. */
const sseEvent = (data: { type: string } & Record<string, unknown>) =>
  `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`

const sseStart = () =>
  sseEvent({ type: 'message_start', message: { id: 'msg', role: 'assistant', content: [] } })

/** A complete streamed tool call. */
export function sseToolCall(id: string, name: string, input: Record<string, unknown>): string {
  return (
    sseStart() +
    sseEvent({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id, name, input: {} },
    }) +
    sseEvent({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    }) +
    sseEvent({ type: 'content_block_stop', index: 0 }) +
    sseEvent({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) +
    sseEvent({ type: 'message_stop' })
  )
}

/** The opening of a streamed text reply; follow with sseText deltas and sseTextEnd. */
export const sseTextStart = () =>
  sseStart() +
  sseEvent({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
export const sseText = (text: string) =>
  sseEvent({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
export const sseTextEnd = () =>
  sseEvent({ type: 'content_block_stop', index: 0 }) +
  sseEvent({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) +
  sseEvent({ type: 'message_stop' })
/** A complete streamed text reply. */
export const sseReply = (text: string) => sseTextStart() + sseText(text) + sseTextEnd()

export async function configureProvider(page: Page): Promise<void> {
  await passConnectionTest(page)
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'anthropic')
  await panel.locator('#model').fill('test-model')
  // Memory only; every provider request is answered by a mock.
  await panel.locator('#key').fill('fake-gladoffice-test-key')
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  // Use these settings tests the key: a pass makes the configuration usable (the check on
  // the AI button) and, the first time, offers the assistant in a modal (shell.md, Agent dock)
  await dismissReadyOffer(page)
  await closeAiDock(page)
}

/**
 * After a passing Use these settings: the check on the AI button, then Cancel on the ready
 * offer when it comes (only when no usable configuration existed before).
 */
export async function dismissReadyOffer(page: Page): Promise<void> {
  // attached, not visible: on a phone the AI button is a row of the bar's Menu
  await expect(page.locator('#ai-button .ai-ready-check')).toBeAttached()
  const ready = page.getByRole('dialog', { name: 'The AI assistant is ready' })
  const offered = await ready.waitFor({ timeout: 2_000 }).then(
    () => true,
    () => false,
  )
  if (offered) await ready.getByRole('button', { name: 'Cancel' }).click()
  await expect(ready).toBeHidden()
}

const tested = new WeakSet<Page>()
/** The connection test of Use these settings (Anthropic's model lookup) passes. */
export async function passConnectionTest(page: Page): Promise<void> {
  if (tested.has(page)) return
  tested.add(page)
  await page.route('https://api.anthropic.com/v1/models/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ id: 'test-model', type: 'model' }),
    }),
  )
}

type Stream = {
  body: string
  aborted: boolean
  controller: ReadableStreamDefaultController<Uint8Array>
}
type Provider = {
  streams: Stream[]
  push(index: number, text: string): void
  close(index: number): void
}
type ProviderWindow = Window & { __gladofficeProvider?: Provider }

/**
 * Answer provider requests in the shell page with streams the test feeds and holds
 * open, so a draft can be watched mid-stream. Install before `page.goto`.
 */
export async function streamingProvider(page: Page) {
  await page.addInitScript((url) => {
    if (window.top !== window) return
    const encoder = new TextEncoder()
    const provider: Provider = {
      streams: [],
      push(index, text) {
        provider.streams[index]!.controller.enqueue(encoder.encode(text))
      },
      close(index) {
        // The client may already have released the body after the terminal event.
        try {
          provider.streams[index]!.controller.close()
        } catch {
          /* Already closed or aborted. */
        }
      },
    }
    ;(window as ProviderWindow).__gladofficeProvider = provider
    const original = window.fetch.bind(window)
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === 'string' ? input : 'url' in input ? input.url : input.href
      if (!target.startsWith(url)) return original(input, init)
      let controller!: ReadableStreamDefaultController<Uint8Array>
      const body = new ReadableStream<Uint8Array>({
        start(value) {
          controller = value
        },
      })
      const stream: Stream = {
        body: typeof init?.body === 'string' ? init.body : '',
        aborted: false,
        controller,
      }
      provider.streams.push(stream)
      init?.signal?.addEventListener('abort', () => {
        stream.aborted = true
        try {
          controller.error(new DOMException('The request was aborted.', 'AbortError'))
        } catch {
          /* Already closed. */
        }
      })
      return Promise.resolve(
        new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
      )
    }
  }, ANTHROPIC)
  return {
    /** Request bodies so far, in order. */
    requests: () =>
      page.evaluate(() =>
        (window as ProviderWindow).__gladofficeProvider!.streams.map((stream) => stream.body),
      ),
    aborted: (index: number) =>
      page.evaluate(
        (at) => (window as ProviderWindow).__gladofficeProvider!.streams[at]?.aborted ?? false,
        index,
      ),
    push: (index: number, text: string) =>
      page.evaluate(
        ([at, chunk]) => (window as ProviderWindow).__gladofficeProvider!.push(at, chunk),
        [index, text] as const,
      ),
    close: (index: number) =>
      page.evaluate((at) => (window as ProviderWindow).__gladofficeProvider!.close(at), index),
    /** Feed a whole reply and end the stream. */
    reply: (index: number, sse: string) =>
      page.evaluate(
        ([at, chunk]) => {
          ;(window as ProviderWindow).__gladofficeProvider!.push(at, chunk)
          ;(window as ProviderWindow).__gladofficeProvider!.close(at)
        },
        [index, sse] as const,
      ),
  }
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
/** One buffered Anthropic reply. */
export type MessageReply = { content: unknown[]; stop_reason: string }
export const textReply = (value: string): MessageReply => ({
  content: [{ type: 'text', text: value }],
  stop_reason: 'end_turn',
})
let toolCalls = 0
export const toolReply = (name: string, input: unknown): MessageReply => ({
  content: [{ type: 'tool_use', id: `toolu_helper_${++toolCalls}`, name, input }],
  stop_reason: 'tool_use',
})

/** The JSON a tool answered, from the last tool result in a provider request body. */
export function lastToolResult(body: string): Record<string, unknown> {
  const { messages } = JSON.parse(body) as {
    messages: { content: string | { type: string; content?: unknown }[] }[]
  }
  for (const message of [...messages].reverse()) {
    if (typeof message.content === 'string') continue
    const result = message.content.find((block) => block.type === 'tool_result')
    if (!result) continue
    const content = result.content
    return JSON.parse(
      typeof content === 'string'
        ? content
        : (content as { text: string }[]).map((part) => part.text).join(''),
    ) as Record<string, unknown>
  }
  throw new Error('no tool result')
}

/**
 * Answer each provider request with the next buffered reply (or one made from the
 * request body); returns the request bodies in order, and `keys` the key each carried.
 * Nothing leaves the machine.
 */
export async function mockMessages(
  page: Page,
  replies: (MessageReply | ((body: string) => MessageReply))[],
  keys: string[] = [],
): Promise<string[]> {
  const requests: string[] = []
  await page.route(ANTHROPIC, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = route.request().postData() ?? ''
    requests.push(body)
    keys.push(route.request().headers()['x-api-key'] ?? '')
    const next = replies.shift() ?? textReply('Done.')
    const reply = typeof next === 'function' ? next(body) : next
    await route
      .fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', ...reply }),
      })
      .catch(() => {
        /* The page aborted the request (Stop). */
      })
  })
  return requests
}
