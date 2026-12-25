// SPDX-License-Identifier: Apache-2.0
import { documentEdits } from '@gladoffice/platform/document-edits'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSheetsAgentBinding } from '../src/renderer/ai/shared-agent-binding'
import { value, workbookFixture } from './shared-agent-fixture'
const edits = documentEdits({ onDirty() {} })
const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))
describe('Sheets mount binding', () => {
  it('Sheets mount registers the canonical surface without changing manual save behavior', async () => {
    // Every save path goes through these two: the controller's save request to
    // the shell and the bridge's capture.
    const saveWorkbookEdits = vi.fn()
    const dispatchEvent = vi.fn(() => true)
    vi.stubGlobal('window', { desktopApi: { saveWorkbookEdits }, dispatchEvent })
    const f = workbookFixture()
    fixtures.push(f)
    const binding = createSheetsAgentBinding('tab', edits)
    binding.register(async () => f.surface)
    binding.opened(true)
    expect(
      value(await binding.surface.inspect({})).manifest.tools.some(
        (tool) => tool.name === 'propose_operations',
      ),
    ).toBe(true)
    binding.dispose()
    expect(await binding.surface.inspect({})).toMatchObject({
      ok: false,
      code: 'disposed',
    })
    expect(saveWorkbookEdits).not.toHaveBeenCalled()
    expect(dispatchEvent).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it('a request while the workbook opens waits for it and never reads the placeholder grid', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const load = vi.fn(async () => f.surface)
    const binding = createSheetsAgentBinding('tab', edits)
    binding.register(load)
    const outcome = vi.fn()
    const asked = binding.surface.inspect({}).then(outcome)
    const begun = binding.surface.beginRun({ runId: 'run', attachmentIds: [] })
    await binding.surface.assess!({ runId: 'none', call: { id: 'c', name: 'x', input: {} } })
    expect(outcome).not.toHaveBeenCalled()
    binding.opened(true)
    await asked
    expect(outcome.mock.calls[0]![0]).toMatchObject({ ok: true })
    expect(await begun).toMatchObject({ ok: true })
    binding.dispose()
  })
  it('a workbook that fails to open, or closes, refuses a waiting request at once', async () => {
    const load = vi.fn()
    const failed = createSheetsAgentBinding('tab', edits)
    failed.register(load)
    const asked = failed.surface.inspect({})
    failed.opened(false)
    const refused = { ok: false, code: 'stale', message: 'The workbook is not open' }
    expect(await asked).toEqual(refused)
    expect(await failed.surface.inspect({})).toEqual(refused)
    vi.useFakeTimers()
    try {
      const slow = createSheetsAgentBinding('tab', edits).surface.inspect({})
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await slow).toEqual({ ...refused, message: 'The workbook is still opening' })
    } finally {
      vi.useRealTimers()
    }
    const closed = createSheetsAgentBinding('tab', edits)
    const waiting = closed.surface.inspect({})
    closed.dispose()
    expect(await waiting).toMatchObject({ ok: false, code: 'disposed' })
    expect(load).not.toHaveBeenCalled()
  })
  it('the mount binding forwards assess, so the dock asks before deleting a sheet', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const binding = createSheetsAgentBinding('tab', edits)
    binding.register(async () => f.surface)
    await f.begin()
    const call = {
      id: 'call',
      name: 'propose_operations',
      input: { summary: 'Edit', operations: [{ op: 'deleteSheet', sheetId: 'total' }] },
    }
    expect(value(await binding.surface.assess!({ runId: 'run', call }))).toEqual({
      kind: 'delete-sheets',
      count: 1,
    })
    binding.dispose()
  })
  it('launches a captured selection through the supplied host without a provider or save action', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const requestAgent = vi.fn()
    const binding = createSheetsAgentBinding('tab', edits, { requestAgent })
    binding.register(async () => f.surface)
    binding.opened(true)
    expect(await binding.launch({ selection: { sheetId: 'data', a1: 'B2:C3' } })).toBe(true)
    expect(requestAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'tab',
        requestId: expect.any(String),
        selectionId: expect.any(String),
        intent: 'compose',
      }),
    )
    const launch = requestAgent.mock.calls[0]![0]
    expect(
      value(await binding.surface.inspect({ selectionId: launch.selectionId })).selection?.summary,
    ).toBe('data!B2:C3')
    binding.dispose()
    expect(await binding.launch()).toBe(false)
  })
  it('Sheets AI ribbon actions and the selection Ask launch into the dock', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const requestAgent = vi.fn()
    const binding = createSheetsAgentBinding('tab', edits, { requestAgent })
    binding.register(async () => f.surface)
    const selection = { sheetId: 'data', a1: 'B2:C3' }
    expect(await binding.launch({ selection, presetId: 'sheets.translate:Deutsch' })).toBe(true)
    expect(requestAgent).toHaveBeenLastCalledWith({
      sessionId: 'tab',
      requestId: expect.any(String),
      selectionId: expect.any(String),
      presetId: 'sheets.translate:Deutsch',
      intent: 'send-preset',
    })
    expect(await binding.launch({ selection, instruction: '  Sum each row  ' })).toBe(true)
    expect(requestAgent).toHaveBeenLastCalledWith({
      sessionId: 'tab',
      requestId: expect.any(String),
      selectionId: expect.any(String),
      instruction: 'Sum each row',
      intent: 'send',
    })
    // Nothing selected: a whole-sheet action carries no selection.
    expect(await binding.launch({ selection: null, presetId: 'sheets.check' })).toBe(true)
    expect(requestAgent.mock.lastCall![0]).toEqual({
      sessionId: 'tab',
      requestId: expect.any(String),
      presetId: 'sheets.check',
      intent: 'send-preset',
    })
    // Citation links select the cited range through the registered App handler.
    const navigate = vi.fn()
    binding.setNavigator(navigate)
    binding.navigate('sheetnav://Data!B2:C3')
    expect(navigate).toHaveBeenCalledExactlyOnceWith('sheetnav://Data!B2:C3')
    binding.setNavigator(null)
    binding.navigate('sheetnav://Data!B2')
    expect(navigate).toHaveBeenCalledOnce()
    expect(await binding.launch({ selection, instruction: '   ' })).toBe(false)
    expect(await binding.launch({ selection, instruction: 'x', presetId: 'sheets.check' })).toBe(
      false,
    )
    expect(requestAgent).toHaveBeenCalledTimes(3)
  })
  it('releases a captured selection the shell dropped and ignores unknown or late releases', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const binding = createSheetsAgentBinding('tab', edits)
    binding.releaseSelection('before-start')
    binding.register(async () => f.surface)
    binding.opened(true)
    await binding.surface.inspect({})
    const kept = f.surface.captureSelection({ sheetId: 'data', a1: 'B2' })!
    const dropped = f.surface.captureSelection({ sheetId: 'data', a1: 'C3' })!
    binding.releaseSelection(dropped)
    binding.releaseSelection('unknown')
    expect(await f.surface.inspect({ selectionId: dropped })).toMatchObject({
      ok: false,
      code: 'stale',
    })
    expect(value(await f.surface.inspect({ selectionId: kept })).selection?.summary).toBe('data!B2')
    binding.dispose()
    expect(() => binding.releaseSelection(kept)).not.toThrow()
  })
})

it('Sheets agent loads on first use and shares that load between requests', async () => {
  const f = workbookFixture()
  fixtures.push(f)
  const binding = createSheetsAgentBinding('tab', edits)
  const load = vi.fn(async () => f.surface)
  binding.register(load)
  binding.opened(true)
  expect(load).not.toHaveBeenCalled()
  const replies = await Promise.all([binding.surface.inspect({}), binding.surface.inspect({})])
  expect(replies.every((reply) => reply.ok)).toBe(true)
  expect(load).toHaveBeenCalledOnce()
  binding.dispose()
})

it('Sheets agent reports a load failure and retries on the next request', async () => {
  const f = workbookFixture()
  fixtures.push(f)
  const binding = createSheetsAgentBinding('tab', edits)
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error('Download failed'))
    .mockResolvedValue(f.surface)
  binding.register(load)
  binding.opened(true)
  expect(await binding.surface.inspect({})).toMatchObject({ ok: false, message: 'Download failed' })
  expect((await binding.surface.inspect({})).ok).toBe(true)
  binding.dispose()
})

it('closing Sheets during an agent load prevents the pending launch', async () => {
  const f = workbookFixture()
  fixtures.push(f)
  const requestAgent = vi.fn()
  const dispose = vi.spyOn(f.surface, 'dispose')
  const binding = createSheetsAgentBinding('tab', edits, { requestAgent })
  let finish!: (surface: typeof f.surface) => void
  binding.register(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const launch = binding.launch({ selection: { sheetId: 'data', a1: 'B2' } })
  binding.dispose()
  finish(f.surface)
  expect(await launch).toBe(false)
  expect(requestAgent).not.toHaveBeenCalled()
  expect(dispose).toHaveBeenCalledOnce()
})
