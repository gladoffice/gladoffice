// SPDX-License-Identifier: Apache-2.0
// The dock's workspace tools beside the editor's own (docs/spec/agent-rpc.md, Workspace
// control › The dock).
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentSkill } from '@gladoffice/agent-core'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
  vi.restoreAllMocks()
})
const toolCall = (name: string, input: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: '',
            tool_calls: [{ id: 'call', function: { name, arguments: JSON.stringify(input) } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
    }),
  )

it("the dock session offers workspace tools beside the editor's own", async () => {
  await setConfiguration(config)
  const state = editor()
  const executeTool = vi.fn(async () => ({ output: '{"tabs":[]}', summary: 'tabs_list' }))
  const reserved: (readonly string[])[] = []
  const workspace = {
    skill: vi.fn((_current: () => boolean, names: readonly string[]): AgentSkill => {
      reserved.push(names)
      return {
        id: 'workspace',
        systemPrompt: 'Workspace tools.',
        tools: [{ name: 'tabs_list', description: 'List tabs', inputSchema: { type: 'object' } }],
        executeTool,
      }
    }),
    endRun: vi.fn(async () => {}),
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(toolCall('tabs_list', {}))
    .mockResolvedValue(response('Done'))
  const session = createAgentSession({
    surface: state.surface,
    sessionId: 's',
    fetch,
    workspace: async () => workspace,
  })
  sessions.push(session)
  const result = await session.send({ text: 'Which tabs are open?' })
  expect(result).toMatchObject({ accepted: true, outcome: 'finished', changes: [] })
  const first = JSON.parse(fetch.mock.calls[0]![1].body)
  expect(first.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual([
    'append',
    'tabs_list',
  ])
  // the editor's own tool names are reserved: a workspace tool never shadows them
  expect(reserved[0]).toEqual(['append', 'read_attachment'])
  expect(executeTool).toHaveBeenCalledTimes(1)
  expect(state.surface.execute).not.toHaveBeenCalled()
  // the run's end also ends the editor runs the workspace tools began elsewhere
  expect(workspace.endRun).toHaveBeenCalledTimes(1)
})

it("the dock shows a running tool's progress on its row until it finishes", async () => {
  await setConfiguration(config)
  const state = editor()
  let report!: (progress: { done: number; total: number }) => void
  let finish!: () => void
  vi.mocked(state.surface.execute).mockImplementationOnce(async (_request, options) => {
    report = (progress) => options?.onProgress?.(progress)
    await new Promise<void>((resolve) => (finish = resolve))
    return { ok: true, value: { output: 'Recognized 2 pages.', summary: 'OCR', mutated: true } }
  })
  let workspaceProgress: unknown
  const workspace = {
    skill: vi.fn((_current: () => boolean, _names: readonly string[], onProgress?: unknown) => {
      workspaceProgress = onProgress
      return { id: 'workspace', systemPrompt: '', tools: [], executeTool: vi.fn() }
    }),
    endRun: vi.fn(async () => {}),
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response('', true))
    .mockResolvedValue(response('Done'))
  const session = createAgentSession({
    surface: state.surface,
    sessionId: 's',
    fetch,
    workspace: async () => workspace as never,
  })
  sessions.push(session)
  const sent = session.send({ text: 'Recognize the text.' })
  await vi.waitFor(() => expect(report).toBeDefined())
  report({ done: 1, total: 2 })
  expect(session.snapshot.tools).toEqual([
    { call: expect.objectContaining({ name: 'append' }), progress: { done: 1, total: 2 } },
  ])
  finish()
  await sent
  expect(session.snapshot.tools[0]).not.toHaveProperty('progress')
  expect(session.snapshot.tools[0]!.execution).toMatchObject({ summary: 'OCR' })
  // a late report after the row finished changes nothing
  report({ done: 2, total: 2 })
  expect(session.snapshot.tools[0]).not.toHaveProperty('progress')
  // workspace tools report through the same row updates
  expect(workspaceProgress).toEqual(expect.any(Function))
})
