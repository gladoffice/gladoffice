// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentContext, AgentSurface, Reply } from '@gladoffice/platform'
import {
  buildCopyPrompt,
  COUNTDOWN_SECONDS,
  createPromptSession,
  startCountdown,
} from '../src/copy-prompt'
import type { AgentSession } from '../src/agent-session-types'
import { forgetConfiguration, setConfiguration } from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const TAB = { id: 'tab-7', title: 'Quarterly report', kind: 'docs' }
const DOCUMENT = 'Revenue grew 12 % in the third quarter.'
const SELECTED = 'grew 12 %'

describe('copy prompt builder', () => {
  it('the prompt names the tab id, kind and title and how to use the live tools', () => {
    const prompt = buildCopyPrompt({ text: 'Make the title bold.', tab: TAB, app: 'web' })
    expect(prompt).toContain('"tab-7"')
    expect(prompt).toContain('docs')
    expect(prompt).toContain('"Quarterly report"')
    for (const tool of ['live_status', 'live_connect', 'live_tab_inspect', 'live_tab_execute'])
      expect(prompt).toContain(tool)
    expect(prompt).toContain('"web"')
    expect(prompt).toMatch(/undo/i)
    expect(buildCopyPrompt({ text: 'x', tab: TAB, app: 'desktop' })).toContain('"desktop"')
  })

  it('the prompt carries the selection id and never the document or the selection text', () => {
    const prompt = buildCopyPrompt({
      text: 'Shorten this.',
      tab: TAB,
      selectionId: 'abc:selection:3',
      app: 'web',
    })
    expect(prompt).toContain('"abc:selection:3"')
    expect(prompt).toContain('selectionId')
    expect(prompt).not.toContain(DOCUMENT)
    expect(prompt).not.toContain(SELECTED)
    // without a selection there is no selection line
    expect(buildCopyPrompt({ text: 'x', tab: TAB, app: 'web' })).not.toContain('selectionId')
  })

  it("the prompt ends with the user's text, after standing instructions and the style", () => {
    const prompt = buildCopyPrompt({
      text: 'Rewrite the intro in a friendlier tone.',
      tab: TAB,
      app: 'web',
      instructions: "\n\nThe user's standing instructions for this editor:\nUse British spelling.",
      style: { id: 'risograph', name: 'Risograph' },
    })
    expect(prompt.endsWith('Rewrite the intro in a friendlier tone.')).toBe(true)
    const instructions = prompt.indexOf('Use British spelling.')
    const style = prompt.indexOf('risograph')
    expect(instructions).toBeGreaterThan(0)
    expect(style).toBeGreaterThan(instructions)
    expect(prompt.indexOf('Rewrite the intro')).toBeGreaterThan(style)
  })

  it('the prompt says how to connect when the live connection is missing', () => {
    const prompt = buildCopyPrompt({ text: 'x', app: 'web' })
    expect(prompt).toContain('https://gladoffice.com/connector')
    expect(prompt).toContain('npx gladoffice setup')
    // without a tab it names the active one
    expect(prompt).toMatch(/active tab/)
  })

  it('the Home conversation prompt says where the user is and names no document', () => {
    const prompt = buildCopyPrompt({ text: 'Where are Settings?', app: 'web', where: 'On Home.' })
    expect(prompt).toContain('On Home.')
    expect(prompt).toContain('live_find_control')
    expect(prompt).not.toMatch(/active tab|live_tab_inspect/)
  })
})

describe('copy prompt countdown', () => {
  afterEach(() => vi.useRealTimers())

  it('the countdown ticks from five, closes at zero and stops for good', () => {
    vi.useFakeTimers()
    expect(COUNTDOWN_SECONDS).toBe(5)
    const ticks: number[] = []
    const done = vi.fn()
    startCountdown({ onTick: (left) => ticks.push(left), onDone: done })
    expect(ticks).toEqual([5])
    vi.advanceTimersByTime(4000)
    expect(ticks).toEqual([5, 4, 3, 2, 1])
    expect(done).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(done).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    expect(done).toHaveBeenCalledTimes(1)

    const stopped: number[] = []
    const never = vi.fn()
    const countdown = startCountdown({ onTick: (left) => stopped.push(left), onDone: never })
    vi.advanceTimersByTime(2000)
    countdown.stop()
    vi.advanceTimersByTime(10_000)
    expect(stopped).toEqual([5, 4, 3])
    expect(never).not.toHaveBeenCalled()
    // stopping again is harmless
    countdown.stop()
  })
})

describe('prompt session', () => {
  const sessions: AgentSession[] = []
  afterEach(async () => {
    for (const session of sessions.splice(0)) await session.dispose()
    await forgetConfiguration()
  })
  const surface = (): AgentSurface & { inspect: ReturnType<typeof vi.fn> } => {
    const context: AgentContext = {
      manifest: { domain: 'docs', tools: [], systemPrompt: '' },
      document: DOCUMENT,
      selection: { id: 'abc:selection:1', summary: SELECTED },
    }
    const unused = async (): Promise<Reply<never>> => ({
      ok: false,
      code: 'unsupported',
      message: 'unused',
    })
    return {
      inspect: vi.fn(async () => ({ ok: true as const, value: context })),
      beginRun: vi.fn(unused),
      execute: vi.fn(unused),
      endRun: vi.fn(unused),
      undoRun: vi.fn(unused),
    }
  }
  async function open(copy: (text: string) => Promise<boolean>) {
    await setConfiguration({ provider: 'prompt', apiKey: '', model: '', remember: false })
    const editor = surface()
    const session = createPromptSession({
      surface: editor,
      tab: () => TAB,
      instructions: async () => '',
      copy,
      app: () => 'web',
    })
    sessions.push(session)
    return { session, editor }
  }

  it('prompt session copies on send, publishes the prompt and finishes without a run', async () => {
    const copied: string[] = []
    const { session, editor } = await open(async (text) => {
      copied.push(text)
      return true
    })
    expect(session.copiesPrompt).toBe(true)
    const result = await session.send({ text: 'Fix the typos.', selectionId: 'abc:selection:1' })
    expect(result).toMatchObject({ accepted: true, outcome: 'finished', changes: [], error: null })
    // the copy started in the send call itself (the click's user activation)
    expect(copied).toHaveLength(1)
    expect(copied[0]).toContain('Fix the typos.')
    expect(copied[0]).toContain('"abc:selection:1"')
    expect(copied[0]).not.toContain(DOCUMENT)
    const snapshot = session.snapshot
    expect(snapshot.prompt).toMatchObject({ text: copied[0], copied: true })
    expect(snapshot.status).toBe('idle')
    expect(snapshot.runs).toEqual([])
    expect(snapshot.displayMessages?.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Fix the typos.'],
    ])
    // no editor run: the harness's edits are its own bridge runs
    expect(editor.beginRun).not.toHaveBeenCalled()
    const first = snapshot.prompt!.id
    await session.send({ text: 'Again.' })
    expect(session.snapshot.prompt!.id).not.toBe(first)
  })

  it('prompt session reports a failed copy', async () => {
    const { session } = await open(async () => false)
    await session.send({ text: 'Fix the typos.' })
    expect(session.snapshot.prompt).toMatchObject({ copied: false })
    expect(session.snapshot.prompt!.text).toContain('Fix the typos.')
  })
})
