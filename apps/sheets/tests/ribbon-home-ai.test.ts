// SPDX-License-Identifier: Apache-2.0
// The ribbon's AI entries at the command layer, from the ribbon model to the dock request.
// The AI panel opens from the shell's AI button and its chips carry AI Check and AI Analyze
// (docs/spec/editors.md, Sheets): Home has no AI group; Review › Translate (ai-run:<language>)
// stays. The controller's actions are the App's own (createChromeActions), and the dock
// request comes from the real agent binding.
import { documentEdits } from '@gladoffice/platform/document-edits'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChromeCommand } from '../src/chrome/commands'
import { HOME } from '../src/chrome/ribbon/home-insert'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'
import { translator } from '../src/chrome/i18n'
import { createChromeActions } from '../src/renderer/app/chrome-actions'
import { createSheetsAgentBinding } from '../src/renderer/ai/shared-agent-binding'
import { workbookFixture } from './shared-agent-fixture'

const edits = documentEdits({ onDirty() {} })
const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))

/** The App's chrome actions, whose AI launch is recorded. */
function actions() {
  const launches: { presetId?: string; instruction?: string }[] = []
  const chromeActions = createChromeActions({
    runAiPreset: (presetId: string) => void launches.push({ presetId }),
  } as unknown as Parameters<typeof createChromeActions>[0])
  return { launches, chromeActions }
}

describe('the ribbon AI entries reach the agent dock', () => {
  it('Home has no AI group: the panel opens from the shell and its chips carry Check and Analyze', () => {
    const context = {
      lang: 'en',
      s: { ...EMPTY_SNAPSHOT, openingWorkbook: false },
      t: translator('en'),
      colors: { font: '#c00000', fill: '#fff2cc', border: '#000000' },
      formulaNames: () => [],
    } as never
    const groups = HOME.groups(context)
    expect(groups[0]!.label).toBe('appGroupClipboard')
    expect(JSON.stringify(groups)).not.toMatch(/sheets\.(check|analyze)/)
  })

  it('Review › Translate (ai-run:<language>) sends the sheets.translate preset', () => {
    const { launches, chromeActions } = actions()
    const commands: string[] = []
    const handled = runChromeCommand('ai-run:Deutsch', {
      snapshot: EMPTY_SNAPSHOT,
      actions: {
        pivotEditSeed: () => null,
        refreshPivot: () => null,
        command: (command: string) => void commands.push(command),
        runAiPreset: chromeActions.runAiPreset,
      },
      t: ((key: string) => key) as never,
      openDialog: () => {},
    })
    expect(handled).toBe(true)
    expect(launches).toEqual([{ presetId: 'sheets.translate:Deutsch' }])
    expect(commands).toEqual([])
  })

  it('the AI Analyze preset launch asks the dock to send sheets.analyze with the selection', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const requestAgent = vi.fn()
    const binding = createSheetsAgentBinding('tab', edits, { requestAgent })
    binding.register(async () => f.surface)
    const selection = { sheetId: 'data', a1: 'A1:B4' }
    expect(await binding.launch({ selection, presetId: 'sheets.analyze' })).toBe(true)
    expect(requestAgent).toHaveBeenCalledExactlyOnceWith({
      sessionId: 'tab',
      requestId: expect.any(String),
      selectionId: expect.any(String),
      presetId: 'sheets.analyze',
      intent: 'send-preset',
    })
    binding.dispose()
  })
})
