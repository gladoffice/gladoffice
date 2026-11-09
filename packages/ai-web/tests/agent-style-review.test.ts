// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/ai.md and ai-panel-runtime-ui.md, Style and Review before finishing
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import type { AgentContext, AgentSurface, Reply, ToolExecution } from '@gladoffice/platform'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentPanelModel, type AgentPanelModelOptions } from '../src/agent-panel'
import {
  createAgentSession,
  type AgentSession,
  type AgentSessionSnapshot,
} from '../src/agent-session'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'
import { forgetConfiguration, getReview, setConfiguration, setReview } from '../src/settings'
import { config } from './agent-session-fixtures'

const REVIEW_KEY = 'gladoffice.ai.review.v1'
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  flushSync()
}

// ── a design editor with an edit, its check and its render
const issues = JSON.stringify({
  valid: true,
  errors: [],
  warnings: [],
  counts: { error: 0, warn: 1, info: 0 },
  issues: [{ n: 1, page: 0, severity: 'warn', message: 'title overlaps the photo' }],
})
function designEditor() {
  let active: string | null = null
  const context: AgentContext = {
    document: 'a poster',
    selection: null,
    manifest: {
      domain: 'artboard',
      systemPrompt: 'Design editor',
      tools: ['design_apply', 'design_check', 'render'].map((name) => ({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
      })),
    },
  }
  const surface: AgentSurface = {
    inspect: vi.fn(async () => ({ ok: true as const, value: context })),
    beginRun: vi.fn(async (request) => {
      active = request.runId
      return { ok: true as const, value: null }
    }),
    execute: vi.fn(async (request): Promise<Reply<ToolExecution>> => {
      if (active !== request.runId) return { ok: false, code: 'stale', message: 'stopped' }
      const name = request.call.name
      if (name === 'design_apply')
        return {
          ok: true,
          value: { output: 'applied', summary: 'Changed the title', mutated: true },
        }
      if (name === 'design_check')
        return { ok: true, value: { output: issues, summary: '1 issue' } }
      return {
        ok: true,
        value: {
          output: 'Rendered page 0',
          summary: 'Rendered page 0',
          images: [{ base64: 'QUJD', mime: 'image/png' }],
        },
      }
    }),
    endRun: vi.fn(async () => {
      active = null
      return { ok: true as const, value: null }
    }),
    undoRun: vi.fn(async () => ({ ok: true as const, value: 'gone' as const })),
    verifyResponse: vi.fn(async () => ({ ok: true as const, value: null })),
    assess: vi.fn(async () => ({ ok: true as const, value: null })),
  }
  return { surface }
}
const reply = (text: string, tool?: string) =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(tool
              ? { tool_calls: [{ id: `call-${tool}`, function: { name: tool, arguments: '{}' } }] }
              : {}),
          },
          finish_reason: tool ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
const bodies = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([, init]) => String((init as RequestInit).body))

const sessions: AgentSession[] = []
const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})
function session(fetch: typeof globalThis.fetch) {
  const { surface } = designEditor()
  const value = createAgentSession({ surface, sessionId: 'design', fetch })
  sessions.push(value)
  return { agent: value, surface }
}

describe('the style handoff', () => {
  it('a chosen style is carried to the agent in the model-facing text only', async () => {
    await setConfiguration(config)
    const fetch = vi.fn().mockResolvedValueOnce(reply('Here is the plan.'))
    const { agent } = session(fetch)
    await agent.send({ text: 'A cafe poster', style: { id: 'bauhaus', name: 'Bauhaus' } })
    const [body] = bodies(fetch)
    expect(body).toContain('style_prompt')
    expect(body).toContain('bauhaus')
    const shown = agent.snapshot.displayMessages?.find((entry) => entry.role === 'user')
    expect(shown?.text).toBe('A cafe poster')
  })

  it('without a style the request is unchanged', async () => {
    await setConfiguration(config)
    const fetch = vi.fn().mockResolvedValueOnce(reply('Sure.'))
    const { agent } = session(fetch)
    await agent.send({ text: 'A cafe poster' })
    expect(bodies(fetch)[0]).not.toContain('[Style]')
  })
})

describe('Review before finishing in the session', () => {
  it('a review-on Send in a visual editor reviews and shows a Review step', async () => {
    await setConfiguration(config)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply('', 'design_apply'))
      .mockResolvedValueOnce(reply('Made the poster.'))
      .mockResolvedValueOnce(reply('', 'design_apply'))
      .mockResolvedValueOnce(reply('Fixed the overlap.'))
      .mockResolvedValueOnce(reply('It is done.'))
    const { agent, surface } = session(fetch)
    const result = await agent.send({ text: 'A cafe poster', review: true })
    expect(result).toMatchObject({ outcome: 'finished', text: 'It is done.' })
    const names = vi.mocked(surface.execute).mock.calls.map(([request]) => request.call.name)
    // two rounds: each after a change, the third answer ends the run
    // the check drew no pictures, so the first page is rendered for a model that reads them;
    // round 2 first checks round 1's fixes again (to keep the better version)
    expect(names).toEqual([
      'design_apply',
      'design_check',
      'render',
      'design_apply',
      'design_check',
      'design_check',
      'render',
    ])
    const sent = bodies(fetch)
    expect(sent[2]).toContain('[Review before finishing]')
    expect(sent[2]).toContain('title overlaps the photo')
    expect(sent[2]).toContain('image_url')
    expect(agent.snapshot.tools.filter((row) => row.call.name === 'review')).toHaveLength(2)
    // the answer before the round stays in the transcript; the review message never shows
    const said = agent.snapshot.displayMessages?.map((entry) => entry.text) ?? []
    expect(said).toContain('Made the poster.')
    expect(said.join()).not.toContain('Review before finishing')
  })

  it('review off ends the run as before', async () => {
    await setConfiguration(config)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply('', 'design_apply'))
      .mockResolvedValueOnce(reply('Made the poster.'))
    const { agent, surface } = session(fetch)
    const result = await agent.send({ text: 'A cafe poster' })
    expect(result).toMatchObject({ outcome: 'finished', text: 'Made the poster.' })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(vi.mocked(surface.execute)).toHaveBeenCalledTimes(1)
    expect(agent.snapshot.tools.some((row) => row.call.name === 'review')).toBe(false)
  })
})

describe('the review setting', () => {
  it('the review setting is on by default and persists', async () => {
    store.get.mockResolvedValue(null)
    expect(await getReview()).toBe(true)
    await setReview(false)
    expect(store.set).toHaveBeenCalledWith(REVIEW_KEY, false)
    store.get.mockResolvedValue(false)
    expect(await getReview()).toBe(false)
  })
})

// ── the panel
function panel(
  options: AgentPanelModelOptions,
  props: { onChooseStyle?: () => void; available?: boolean } = {},
) {
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: props.available ?? true, generation: 1 },
    context: null,
    messages: [],
    displayMessages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
  }
  const listeners = new Set<(value: AgentSessionSnapshot) => void>()
  const fake = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    send: vi.fn(async () => ({
      runId: 'r',
      accepted: true,
      outcome: 'finished' as const,
      text: '',
      changes: [],
      error: null,
    })),
    stop: vi.fn(async () => {}),
    clear: vi.fn(async () => {
      snapshot = { ...snapshot, messages: [] }
      for (const listener of listeners) listener(snapshot)
      return true
    }),
    deactivate: vi.fn(async () => {}),
  }
  const model = createAgentPanelModel(fake as unknown as AgentSession, options)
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
          ...(props.onChooseStyle ? { onChooseStyle: props.onChooseStyle } : {}),
        },
      },
    }),
  )
  flushSync()
  return { model, session: fake, ui: within(target) }
}

describe('the dock controls', () => {
  it("only a visual editor's panel shows Style and Review before finishing", async () => {
    store.get.mockResolvedValue(null)
    const plain = panel({}, { onChooseStyle: vi.fn() })
    await flush()
    expect(plain.ui.queryByRole('button', { name: agentPanelEnglish.style })).toBeNull()
    expect(plain.ui.queryByRole('checkbox', { name: agentPanelEnglish.reviewToggle })).toBeNull()
    const visual = panel({ visual: true }, { onChooseStyle: vi.fn() })
    await flush()
    expect(visual.ui.getByRole('button', { name: agentPanelEnglish.style })).toBeTruthy()
    const toggle = visual.ui.getByRole('checkbox', {
      name: agentPanelEnglish.reviewToggle,
    }) as HTMLInputElement
    expect(toggle.checked).toBe(true)
  })

  it('the style button opens the host picker and shows the chosen style with a clear control', async () => {
    store.get.mockResolvedValue(null)
    const onChooseStyle = vi.fn()
    const { model, ui, session } = panel({ visual: true }, { onChooseStyle })
    await flush()
    await fireEvent.click(ui.getByRole('button', { name: agentPanelEnglish.style }))
    expect(onChooseStyle).toHaveBeenCalledOnce()
    model.setStyle({ id: 'bauhaus', name: 'Bauhaus' })
    flushSync()
    expect(ui.getByRole('button', { name: 'Style: Bauhaus' })).toBeTruthy()
    model.setDraft('A poster')
    await model.send()
    expect(session.send).toHaveBeenCalledWith(
      expect.objectContaining({ style: { id: 'bauhaus', name: 'Bauhaus' }, review: true }),
    )
    await fireEvent.click(ui.getByRole('button', { name: 'Clear the style Bauhaus' }))
    expect(model.snapshot.style).toBeNull()
    expect(ui.getByRole('button', { name: agentPanelEnglish.style })).toBeTruthy()
  })

  it('New chat clears the chosen style', async () => {
    store.get.mockResolvedValue(null)
    const { model } = panel({ visual: true }, { onChooseStyle: vi.fn() })
    await flush()
    model.setStyle({ id: 'bauhaus', name: 'Bauhaus' })
    expect(await model.newChat()).toBe(true)
    expect(model.snapshot.style).toBeNull()
  })

  it('toggling Review before finishing stores the setting', async () => {
    store.get.mockResolvedValue(null)
    const { model, ui, session } = panel({ visual: true }, { onChooseStyle: vi.fn() })
    await flush()
    await fireEvent.click(ui.getByRole('checkbox', { name: agentPanelEnglish.reviewToggle }))
    await flush()
    expect(store.set).toHaveBeenCalledWith(REVIEW_KEY, false)
    expect(model.snapshot.review).toBe(false)
    model.setDraft('A poster')
    await model.send()
    expect(session.send).toHaveBeenCalledWith(expect.objectContaining({ review: false }))
  })

  it('the controls hide while no provider is configured', async () => {
    store.get.mockResolvedValue(null)
    const { ui } = panel({ visual: true }, { onChooseStyle: vi.fn(), available: false })
    await flush()
    expect(ui.queryByRole('button', { name: agentPanelEnglish.style })).toBeNull()
    expect(ui.queryByRole('checkbox', { name: agentPanelEnglish.reviewToggle })).toBeNull()
  })
})
