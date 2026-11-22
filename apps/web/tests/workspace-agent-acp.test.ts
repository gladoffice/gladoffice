// SPDX-License-Identifier: Apache-2.0
// The dock's session on the user's local agent (docs/spec/ai-acp.md): the mount creates
// the local agent's session when the provider is one, without attachments, and the other
// kind when the provider changes.
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentHost } from '@gladoffice/platform'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { EditorToShell } from '../src/protocol'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  host: { probe: vi.fn(), start: vi.fn() } as unknown as AgentHost,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, agentHost: f.host },
}))
const { createWorkspaceAgentMount } = await import('../src/workspace-agent')
const settings = await import('@gladoffice/ai-web/settings')

afterEach(async () => {
  await settings.forgetConfiguration()
})

it('the dock runs on the local agent when it is the provider, without attachments', async () => {
  await settings.setConfiguration({
    provider: 'acp',
    agent: 'codex',
    apiKey: '',
    model: '',
    remember: false,
  })
  const sessions: (AgentSession | undefined)[] = []
  const mount = createWorkspaceAgentMount({
    sessionId: 'tab-session',
    send: () => {},
    alive: () => true,
    changed: (session) => sessions.push(session),
    launch: () => {},
    kind: 'docs',
    tab: () => ({ id: 'tab-1', title: 'Notes', kind: 'docs' }),
  })
  mount.receive({ type: 'agent-ready', sessionId: 'tab-session', available: true } as EditorToShell)
  await vi.waitFor(() => expect(mount.session).toBeDefined(), { timeout: 20_000 })
  const local = mount.session!
  // the local agent's session: Undo is the editor's, and no file can be attached
  expect(await local.undo('x')).toMatchObject({ ok: false, code: 'unsupported' })
  expect(mount.attachments).toBeUndefined()
  // nothing started before a Send
  expect(f.host.start).not.toHaveBeenCalled()

  // another kind of provider: the other kind of session
  await settings.setConfiguration({
    provider: 'openai',
    apiKey: 'own-key',
    model: 'm',
    remember: false,
  })
  await vi.waitFor(() => expect(mount.session && mount.session !== local).toBe(true), {
    timeout: 20_000,
  })
  expect(sessions).toContain(undefined)
  expect(local.snapshot.status).toBe('disposed')
  expect(mount.attachments).toBeDefined()
  await mount.dispose()
}, 60_000)
