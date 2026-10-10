// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentSurface } from '@gladoffice/platform'
import { createAgentAttachmentRegistry } from '../src/agent-attachments'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
})
const sheet = (name: string, text = 'a,b\n1,2\n') => new File([text], name, { type: 'text/csv' })
const accept = ['xlsx', 'xlsm', 'xls', 'csv', 'tsv']

it('a run capture hands an executing tool the exact bytes of an accepted attachment only', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const [csv, notes] = registry.register([sheet('Sales.csv'), new File(['hi'], 'notes.txt')])
  const capture = registry.capture('session', [csv!.id, notes!.id])
  const got = await capture.file(csv!.id, accept)
  expect(got).toEqual({ ok: true, name: 'Sales.csv', bytes: expect.any(Uint8Array) })
  if (got.ok) expect(new TextDecoder().decode(got.bytes)).toBe('a,b\n1,2\n')
  expect(await capture.file(notes!.id, accept)).toMatchObject({ ok: false, code: 'unsupported' })
  expect(await capture.file('unknown', accept)).toMatchObject({ ok: false, code: 'expired' })
  capture.dispose()
  expect(await capture.file(csv!.id, accept)).toMatchObject({ ok: false })
})

it('the session reads attachment files only for its active run', async () => {
  await setConfiguration(config)
  const source = editor()
  const registry = createAgentAttachmentRegistry('session')
  const [csv] = registry.register([sheet('Sales.csv')])
  const hold = deferred<Response>()
  const fetch = vi.fn().mockReturnValueOnce(hold.promise)
  const session = createAgentSession({
    surface: source.surface as AgentSurface,
    sessionId: 'session',
    fetch,
    attachments: registry,
  })
  sessions.push(session)
  expect(await session.readAttachmentFile('none', csv!.id, accept)).toMatchObject({ ok: false })
  const run = session.send({ text: 'Merge it', attachments: [{ id: csv!.id, name: 'Sales.csv' }] })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  const runId = session.snapshot.runId!
  expect(await session.readAttachmentFile(runId, csv!.id, accept)).toMatchObject({
    ok: true,
    value: { name: 'Sales.csv' },
  })
  expect(await session.readAttachmentFile('other-run', csv!.id, accept)).toMatchObject({
    ok: false,
    code: 'stale',
  })
  hold.resolve(response('Done'))
  await run
  expect(await session.readAttachmentFile(runId, csv!.id, accept)).toMatchObject({
    ok: false,
    code: 'stale',
  })
})
