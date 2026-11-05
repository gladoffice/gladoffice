// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { createAgentPanelModel, type AgentPanelModel } from '../src/agent-panel'
import { AGENT_CONTINUE_INSTRUCTION } from '../src/agent-panel'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, editor } from './agent-session-fixtures'

const mounted: ReturnType<typeof mount>[] = []
const sessions: AgentSession[] = []
const models: AgentPanelModel[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  for (const model of models.splice(0)) model.dispose()
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})
const reply = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }))

async function setup(
  replies: Response[],
  onNavigate?: (href: string) => void,
  options: Parameters<typeof createAgentPanelModel>[1] = {},
) {
  await setConfiguration(config)
  const source = editor()
  const fetch = vi.fn<typeof globalThis.fetch>()
  for (const next of replies) fetch.mockResolvedValueOnce(next)
  const session = createAgentSession({ surface: source.surface, sessionId: 'session', fetch })
  sessions.push(session)
  const model = createAgentPanelModel(session, options)
  models.push(model)
  const target = document.body.appendChild(document.createElement('div'))
  mounted.push(
    mount(PanelHost, {
      target,
      props: {
        initial: {
          model,
          lang: 'en',
          theme: 'light',
          strings: agentPanelEnglish,
          queueStrings: agentPanelQueueEnglish,
          ...(onNavigate ? { onNavigate } : {}),
        },
      },
    }),
  )
  flushSync()
  return { fetch, session, model, ui: within(target), target }
}
const userText = (fetch: ReturnType<typeof vi.fn>, call: number) =>
  JSON.stringify(
    (
      JSON.parse(String(fetch.mock.calls[call][1].body)) as {
        messages: { role: string; content: unknown }[]
      }
    ).messages.filter((message) => message.role === 'user'),
  )

it('the dock copies a reply and continues a truncated run', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const f = await setup([reply('First half', 'length'), reply('Second half')])
  f.model.setDraft('Write a long answer')
  await f.model.send()
  flushSync()
  expect(f.session.snapshot.incomplete).toBe(true)
  fireEvent.click(f.ui.getByRole('button', { name: 'Copy reply' }))
  expect(writeText).toHaveBeenCalledExactlyOnceWith('First half')
  flushSync()
  expect(f.ui.getByRole('button', { name: 'Copied' })).toBeTruthy()
  fireEvent.click(f.ui.getByRole('button', { name: 'Continue' }))
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(f.session.snapshot.status).toBe('idle'))
  flushSync()
  expect(userText(f.fetch, 1)).toContain(AGENT_CONTINUE_INSTRUCTION)
  expect(f.session.snapshot.incomplete).toBe(false)
  expect(f.ui.queryByRole('button', { name: 'Continue' })).toBeNull()
  // The transcript shows the short label, never the model-facing instruction.
  expect(f.target.textContent).not.toContain(AGENT_CONTINUE_INSTRUCTION)
  expect(f.target.textContent).toContain('Second half')
})

it('the dock says when an answer hit the output limit', async () => {
  const f = await setup([reply('First half', 'length')])
  f.model.setDraft('Write a long answer')
  await f.model.send()
  flushSync()
  expect(f.session.snapshot.incomplete).toBe(true)
  expect(f.session.snapshot.outputLimit).toBe(true)
  expect(f.target.textContent).toContain(agentPanelEnglish.outputLimit)
  expect(f.target.textContent).not.toContain(agentPanelEnglish.incomplete)
  expect(f.ui.getByRole('button', { name: 'Continue' })).toBeTruthy()
})

it('citation links navigate the editor and never render other markup', async () => {
  const onNavigate = vi.fn()
  const f = await setup(
    [
      reply(
        'See [Intro](docnav://block/2), [B2:C3](sheetnav://Data!B2:C3), [site](https://example.com) and <b>bold</b>.',
      ),
    ],
    onNavigate,
  )
  f.model.setDraft('Where?')
  await f.model.send()
  flushSync()
  fireEvent.click(f.ui.getByRole('button', { name: 'Intro' }))
  fireEvent.click(f.ui.getByRole('button', { name: 'B2:C3' }))
  expect(onNavigate.mock.calls).toEqual([['docnav://block/2'], ['sheetnav://Data!B2:C3']])
  expect(f.ui.queryByRole('button', { name: 'site' })).toBeNull()
  expect(f.target.querySelector('a, b')).toBeNull()
  expect(f.target.textContent).toContain('[site](https://example.com) and <b>bold</b>.')
})

it('the dock track toggle follows the document and overrides it per tab', async () => {
  let state = { track: true, forced: false }
  const listeners = new Set<(value: typeof state) => void>()
  const track = {
    get snapshot() {
      return state
    },
    subscribe(listener: (value: typeof state) => void) {
      listeners.add(listener)
      listener(state)
      return () => listeners.delete(listener)
    },
    set: vi.fn((value: boolean | null) => {
      state = { ...state, track: value ?? true }
      for (const listener of listeners) listener(state)
    }),
  }
  const plain = await setup([])
  expect(plain.ui.queryByRole('checkbox', { name: 'Track AI edits as revisions' })).toBeNull()
  const f = await setup([], undefined, { track })
  const box = () =>
    f.ui
      .getAllByRole('checkbox', { name: 'Track AI edits as revisions' })
      .at(-1) as HTMLInputElement
  // Default: the document's Track Changes mode.
  expect(box().checked).toBe(true)
  fireEvent.click(box())
  flushSync()
  expect(track.set).toHaveBeenCalledExactlyOnceWith(false)
  expect(box().checked).toBe(false)
  // A document that forces tracking cannot be switched off.
  state = { track: true, forced: true }
  for (const listener of listeners) listener(state)
  flushSync()
  expect(box().checked).toBe(true)
  expect(box().disabled).toBe(true)
  f.model.dispose()
  expect(listeners.size).toBe(0)
})
