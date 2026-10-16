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
