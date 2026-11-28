// SPDX-License-Identifier: Apache-2.0
import { expect, it, onTestFinished, vi } from 'vitest'
import type { AgentContext, AgentSurface, Reply } from '@gladoffice/platform'
import { createAcpSession } from '../src/acp-session'
import { createPromptSession } from '../src/copy-prompt'
import { deferred, editor } from './agent-session-fixtures'

const modes = [
  {
    mode: 'ACP',
    open: (surface: AgentSurface) =>
      createAcpSession({ surface, sessionId: 'test', host: () => undefined }),
  },
  { mode: 'copy prompt', open: (surface: AgentSurface) => createPromptSession({ surface }) },
]

it.each(modes)(
  '$mode publishes the inspected selection and ignores a late reply after disposal',
  async ({ open }) => {
    const { surface, context } = editor()
    const session = open(surface)
    onTestFinished(() => session.dispose())
    const listener = vi.fn()
    session.subscribe(() => {
      throw new Error('listener failed')
    })
    const unsubscribe = session.subscribe(listener)
    expect(listener.mock.calls[0]![0]).toBe(session.snapshot)
    const reply = await session.inspect({ selectionId: 'picked' })
    expect(reply.ok).toBe(true)
    expect(session.snapshot.context?.selection?.id).toBe('picked')
    if (reply.ok) expect(session.snapshot.context).not.toBe(reply.value)
    expect(listener.mock.calls[1]![0]).toBe(session.snapshot)
    unsubscribe()
    const next = deferred<Reply<AgentContext>>()
    vi.mocked(surface.inspect).mockReturnValueOnce(next.promise)
    const pending = session.inspect()
    await session.dispose()
    const final = session.snapshot
    const late = { ok: true as const, value: context('late') }
    next.resolve(late)
    expect(await pending).toBe(late)
    expect(session.snapshot).toBe(final)
    expect(listener).toHaveBeenCalledTimes(2)
    expect(await session.inspect()).toEqual({
      ok: false,
      code: 'disposed',
      message: 'This editor session is closed.',
    })
  },
)
