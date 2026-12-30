// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentSurface } from '@gladoffice/platform'
import { createAgentAttachmentRegistry, createAttachmentSkill } from '../src/agent-attachments'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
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

it('returns the exact bytes of each supported score extension', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const extensions = ['musicxml', 'mxl', 'mscz', 'mscx', 'mid', 'midi', 'abc', 'xml']
  const bytes = Uint8Array.of(42)
  const files = registry.register(extensions.map((ext) => new File([bytes], 'score.' + ext)))
  const capture = registry.capture(
    'session',
    files.map((f) => f.id),
  )
  for (const f of files)
    expect(await capture.file(f.id, extensions)).toEqual({ ok: true, name: f.name, bytes })
  capture.dispose()
})

it('reads large score attachments as exact bytes while keeping text extraction bounded', async () => {
  for (const ext of ['abc', 'musicxml', 'xml']) {
    const registry = createAgentAttachmentRegistry('session')
    const bytes = new Uint8Array(3 * 1024 * 1024).fill(32)
    const [file] = registry.register([new File([bytes], 'score.' + ext)])
    const capture = registry.capture('session', [file!.id])
    const result = await capture.file(file!.id, [ext])
    expect(result.ok && result.bytes.length).toBe(bytes.length)
    expect(await capture.read(file!.id, 0)).toMatchObject({
      ok: false,
      error: expect.stringContaining('2 MiB'),
    })
    capture.dispose()
  }
})

it('a sound or video file registers and reaches an editor tool as exact bytes', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const bytes = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0])
  const [song, clip] = registry.register([
    new File([bytes], 'Song.MP3', { type: 'audio/mpeg' }),
    new File([new Uint8Array(16)], 'clip.mp4', { type: 'video/mp4' }),
  ])
  expect(song).not.toHaveProperty('picture')
  const capture = registry.capture('session', [song!.id, clip!.id])
  expect(await capture.file(song!.id, ['mp3'])).toEqual({ ok: true, name: 'Song.MP3', bytes })
  expect(await capture.file(clip!.id, ['mp3'])).toMatchObject({ ok: false, code: 'unsupported' })
  expect(() =>
    registry.register([new File([new Uint8Array(1)], 'tape.mkv', { type: 'video/x-matroska' })]),
  ).toThrow('unsupported')
  capture.dispose()
})

it('a song registers and reaches an editor tool as exact bytes', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const bytes = new TextEncoder().encode('{"format": "gladmusic"}')
  const [song] = registry.register([new File([bytes], 'cue.gladmusic')])
  const capture = registry.capture('session', [song!.id])
  expect(await capture.file(song!.id, ['wav', 'gladmusic'])).toMatchObject({ ok: true, bytes })
  capture.dispose()
})

it('a dotLottie file registers and reaches an editor tool as exact bytes', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const bytes = Uint8Array.of(0x50, 0x4b, 3, 4)
  const [lottie] = registry.register([new File([bytes], 'animation.lottie')])
  const capture = registry.capture('session', [lottie!.id])
  expect(await capture.file(lottie!.id, ['lottie'])).toEqual({
    ok: true,
    name: 'animation.lottie',
    bytes,
  })
  capture.dispose()
})

it('read_attachment says a sound or video file has no text', async () => {
  const registry = createAgentAttachmentRegistry('session')
  const references = registry.register([new File([new Uint8Array(8)], 'voice.wav')])
  const capture = registry.capture('session', [references[0]!.id])
  const slice = vi.spyOn(File.prototype, 'slice')
  const skill = createAttachmentSkill(references, capture, () => true)
  const result = await skill.executeTool!({
    id: 'r',
    name: 'read_attachment',
    input: { index: 0 },
  })
  expect(result).toMatchObject({ isError: true })
  expect(result.output).toContain('sound or video file')
  expect(result.output).toContain('attachment:<index>')
  expect(slice).not.toHaveBeenCalled()
  slice.mockRestore()
  capture.dispose()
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
