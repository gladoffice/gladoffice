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
})
