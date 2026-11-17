// SPDX-License-Identifier: Apache-2.0
// The ribbon's AI entries at the command layer, from the ribbon model to the dock request:
// Home › AI assistant (toggleAi), Home › AI Analyze (runAiPreset sheets.analyze) and
// Review › Translate (ai-run:<language>). The controller's actions are the App's own
// (createChromeActions), and the dock request comes from the real agent binding.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChromeCommand } from '../src/chrome/commands'
import { HOME } from '../src/chrome/ribbon/home-insert'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'
import { translator } from '../src/chrome/i18n'
import { createChromeActions } from '../src/renderer/app/chrome-actions'
import { createSheetsAgentBinding } from '../src/renderer/ai/shared-agent-binding'
import { workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))

/** The App's chrome actions, whose AI launch is recorded. */
function actions() {
  const launches: { presetId?: string; instruction?: string }[] = []
  const launchAi = (options: { presetId?: string; instruction?: string } = {}) =>
    void launches.push(options)
  const chromeActions = createChromeActions({
    launchAi,
    runAiPreset: (presetId: string) => launchAi({ presetId }),
  } as unknown as Parameters<typeof createChromeActions>[0])
  return { launches, chromeActions }
}

/** The Home tab's AI buttons, as the ribbon renders them (RibbonItem.svelte runs `run`). */
const aiButtons = () => {
  const context = {
    lang: 'en',
    s: { ...EMPTY_SNAPSHOT, openingWorkbook: false, sheetHasContent: true },
    t: translator('en'),
    colors: { font: '#c00000', fill: '#fff2cc', border: '#000000' },
    formulaNames: () => [],
  } as never
  return HOME.groups(context)
    .flatMap((group) => group.items)
    .flatMap((item) => (item.kind === 'ai-button' ? [item.run] : []))
}

/** What RibbonItem.svelte does on an AI button click. */
const click = (run: string, chromeActions: ReturnType<typeof actions>['chromeActions']) =>
  run === 'toggle' ? chromeActions.toggleAi() : chromeActions.runAiPreset(run)

describe('the ribbon AI entries reach the agent dock', () => {
  it('the Home AI group holds the assistant, AI Check and AI Analyze', () => {
    expect(aiButtons()).toEqual(['toggle', 'sheets.check', 'sheets.analyze'])
  })

  it('Home › AI assistant (toggle) launches the dock with the selection and no preset', () => {
    const { launches, chromeActions } = actions()
    click('toggle', chromeActions)
    expect(launches).toEqual([{}])
  })

  it('Home › AI Analyze sends the sheets.analyze preset', () => {
    const { launches, chromeActions } = actions()
    click('sheets.analyze', chromeActions)
    expect(launches).toEqual([{ presetId: 'sheets.analyze' }])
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
    const binding = createSheetsAgentBinding('tab', { requestAgent })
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
