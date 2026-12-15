// SPDX-License-Identifier: Apache-2.0
import { ICommandService, LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import {
  FormulaExecuteStageType,
  SetFormulaCalculationNotificationMutation,
  UniverFormulaEnginePlugin,
} from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { TriggerCalculationController, UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { disposeUniver } from '../src/renderer/univer-dispose'

async function univerWithFormulas(): Promise<Univer> {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, { id: 'wb', name: 'wb', sheets: {} })
  // the calculation trigger exists once Univer is rendered; a test has no render stage
  univer.__getInjector().get(TriggerCalculationController)
  return univer
}

// The notification the formula engine sends when a calculation starts.
async function startCalculation(univer: Univer): Promise<void> {
  await univer
    .__getInjector()
    .get(ICommandService)
    .executeCommand(
      SetFormulaCalculationNotificationMutation.id,
      { stageInfo: { stage: FormulaExecuteStageType.START } },
      { onlyLocal: true },
    )
}

describe('closing a workbook while a calculation starts', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('leaves no timer behind that throws once Univer is disposed', async () => {
    const univer = await univerWithFormulas()
    vi.useFakeTimers()
    await startCalculation(univer)
    disposeUniver(univer)
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow()
  })

  it('disposes a Univer without the formula plugin', () => {
    const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
    expect(() => disposeUniver(univer)).not.toThrow()
  })

  // When this fails, Univer clears its own timer: delete univer-dispose.ts.
  it("Univer's own dispose still leaves the progress timer that throws", async () => {
    const univer = await univerWithFormulas()
    vi.useFakeTimers()
    await startCalculation(univer)
    univer.dispose()
    expect(() => vi.advanceTimersByTime(2000)).toThrow('Locale not initialized')
  })
})
