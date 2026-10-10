// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSheetsAgentBinding } from '../src/renderer/ai/shared-agent-binding'
import { value, workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))
describe('Sheets mount binding', () => {
  it('registers the canonical surface and retains access updates delivered before React starts', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const binding = createSheetsAgentBinding('tab')
    expect(await binding.surface.inspect(f.request())).toMatchObject({ ok: false, code: 'stale' })
    value(await binding.surface.setAccess({ generation: 1, available: true }))
    binding.register(f.surface)
    expect(
      value(await binding.surface.inspect(f.request())).manifest.tools.some(
        (tool) => tool.tool.name === 'propose_operations',
      ),
    ).toBe(true)
    expect(await binding.surface.setAccess({ generation: 1, available: false })).toMatchObject({
      ok: false,
      code: 'stale',
    })
    binding.dispose()
    expect(await binding.surface.inspect(f.request())).toMatchObject({
      ok: false,
      code: 'disposed',
    })
  })
  it('launches a captured selection through the supplied host without a provider or save action', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const requestAgent = vi.fn(),
      publishOutput = vi.fn()
    const binding = createSheetsAgentBinding('tab', {
      requestAgent,
      publishOutput,
      prepareOutputUndo: vi.fn(),
      undoOutputs: vi.fn(),
    })
    binding.register(f.surface)
    expect(binding.launch({ selection: { sheetId: 'data', a1: 'B2:C3' } })).toBe(true)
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
      value(await binding.surface.inspect({ ...f.request(), selectionId: launch.selectionId }))
        .selection?.summary,
    ).toBe('data!B2:C3')
    expect(publishOutput).not.toHaveBeenCalled()
    binding.dispose()
    expect(binding.launch()).toBe(false)
  })
  it('Sheets AI ribbon actions and the selection Ask launch into the dock', () => {
    const f = workbookFixture()
    fixtures.push(f)
    const requestAgent = vi.fn()
    const binding = createSheetsAgentBinding('tab', {
      requestAgent,
      publishOutput: vi.fn(),
      prepareOutputUndo: vi.fn(),
      undoOutputs: vi.fn(),
    })
    binding.register(f.surface)
    const selection = { sheetId: 'data', a1: 'B2:C3' }
    expect(binding.launch({ selection, presetId: 'sheets.translate:Deutsch' })).toBe(true)
    expect(requestAgent).toHaveBeenLastCalledWith({
      sessionId: 'tab',
      requestId: expect.any(String),
      selectionId: expect.any(String),
      presetId: 'sheets.translate:Deutsch',
      intent: 'send-preset',
    })
    expect(binding.launch({ selection, instruction: '  Sum each row  ' })).toBe(true)
    expect(requestAgent).toHaveBeenLastCalledWith({
      sessionId: 'tab',
      requestId: expect.any(String),
      selectionId: expect.any(String),
      instruction: 'Sum each row',
      intent: 'send',
    })
    // Nothing selected: a whole-sheet action carries no selection.
    expect(binding.launch({ selection: null, presetId: 'sheets.check' })).toBe(true)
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
    expect(binding.launch({ selection, instruction: '   ' })).toBe(false)
    expect(binding.launch({ selection, instruction: 'x', presetId: 'sheets.check' })).toBe(false)
    expect(requestAgent).toHaveBeenCalledTimes(3)
  })
  it('releases a captured selection the shell dropped and ignores unknown or late releases', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const binding = createSheetsAgentBinding('tab')
    binding.releaseSelection('before-start')
    binding.register(f.surface)
    const kept = value(f.surface.captureSelection({ sheetId: 'data', a1: 'B2' })).selectionId
    const dropped = value(f.surface.captureSelection({ sheetId: 'data', a1: 'C3' })).selectionId
    binding.releaseSelection(dropped)
    binding.releaseSelection('unknown')
    expect(await f.surface.inspect({ ...f.request(), selectionId: dropped })).toMatchObject({
      ok: false,
      code: 'expired',
    })
    expect(
      value(await f.surface.inspect({ ...f.request(), selectionId: kept })).selection?.summary,
    ).toBe('data!B2')
    binding.dispose()
    expect(() => binding.releaseSelection(kept)).not.toThrow()
  })
})
