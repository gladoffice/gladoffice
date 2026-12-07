// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAgentSession, type AgentSession } from '@gladoffice/ai-web/agent-session'
import { forgetConfiguration, setConfiguration } from '@gladoffice/ai-web/settings'
import { workbookFixture } from './shared-agent-fixture'
// Workspace package imports exercise the same shared runtime as the editor mount.
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  platform: { settings: store },
}))
const fixtures: ReturnType<typeof workbookFixture>[] = []
const sessions: AgentSession[] = []
const config = {
  provider: 'openai' as const,
  apiKey: 'MOCK_ONLY_KEY',
  model: 'test',
  remember: false,
  verified: true,
}
const response = (tool: boolean) =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: tool ? '' : 'Updated the workbook.',
            ...(tool
              ? {
                  tool_calls: [
                    {
                      id: 'provider-call',
                      function: {
                        name: 'propose_operations',
                        arguments: JSON.stringify({
                          summary: 'Update input',
                          operations: [
                            { op: 'setCell', sheetId: 'data', address: 'A1', value: 7 },
                            { op: 'setFormula', sheetId: 'data', address: 'B1', formula: '=A1*3' },
                          ],
                        }),
                      },
                    },
                  ],
                }
              : {}),
          },
          finish_reason: tool ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  for (const fixture of fixtures.splice(0)) fixture.dispose()
  await forgetConfiguration()
  store.get.mockReset()
  store.set.mockReset()
  vi.unstubAllGlobals()
})
describe('real Sheets operations with mock-provider sessions', () => {
  it('shared Sheets Send applies real DSL cells and recalculates cross-sheet formulas', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const save = vi.fn()
    vi.stubGlobal('window', {
      desktopApi: {
        saveWorkbook: save,
        saveWorkbookAs: save,
        autoRenameWorkbook: save,
        exportWorkbook: save,
      },
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response(true))
      .mockResolvedValueOnce(response(false))
    await setConfiguration(config)
    const session = createAgentSession({ surface: f.surface, sessionId: 'tab', fetch })
    sessions.push(session)
    await session.inspect()
    expect(fetch).not.toHaveBeenCalled()
    const result = await session.send({ text: 'Set the input to 7 and calculate the total.' })
    expect(result).toMatchObject({ accepted: true, outcome: 'finished' })
    expect(result.changes).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(save).not.toHaveBeenCalled()
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
    await expect
      .poll(() => f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue(), {
        timeout: 3000,
      })
      .toBe(21)
    await expect
      .poll(() => f.workbook.getSheetBySheetId('total')!.getRange('A1').getValue(), {
        timeout: 3000,
      })
      .toBe(14)
    expect(f.state.editJournal.cells.get('data')?.get('0:1')?.formula).toBe('=A1*3')
    f.workbook.getSheetBySheetId('data')!.getRange('C1').setValue('Manual edit')
    await forgetConfiguration()
    // A later manual edit comes first; the user undoes it, then the run.
    expect(await session.undo(result.runId)).toEqual({ ok: true, value: 'not-latest' })
    await f.runtime.univerAPI.undo()
    expect(f.workbook.getSheetBySheetId('data')!.getRange('C1').getValue()).toBeFalsy()
    expect(await session.undo(result.runId)).toEqual({ ok: true, value: 'undone' })
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
    await expect
      .poll(() => f.workbook.getSheetBySheetId('total')!.getRange('A1').getValue(), {
        timeout: 3000,
      })
      .toBe(4)
  })
  it('Sheets inspect, provider changes and reads never save or request a provider', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const fetch = vi.fn()
    const save = vi.fn()
    vi.stubGlobal('window', {
      desktopApi: {
        saveWorkbook: save,
        saveWorkbookAs: save,
        autoRenameWorkbook: save,
        exportWorkbook: save,
      },
    })
    const session = createAgentSession({ surface: f.surface, sessionId: 'tab', fetch })
    sessions.push(session)
    await session.inspect()
    await setConfiguration(config)
    await session.inspect()
    await session.deactivate()
    await forgetConfiguration()
    expect(fetch).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(f.state.editJournal.cells.size).toBe(0)
  })
})
