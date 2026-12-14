// SPDX-License-Identifier: Apache-2.0
import type { Univer } from '@univerjs/core'
import { TriggerCalculationController } from '@univerjs/sheets-formula'

/**
 * Disposes a Univer instance that runs the formula plugin. Univer's
 * TriggerCalculationController starts a 1 s progress timer when a calculation starts and
 * clears it only when the calculation ends; its dispose leaves it pending. A fixture
 * disposed mid-calculation then has the timer call LocaleService.t on the disposed
 * service ("Locale not initialized"), an uncaught error in whichever test file the worker
 * runs next. Silencing that one instance's progress label is enough.
 */
export function disposeFormulaUniver(univer: Univer): void {
  const controller = univer.__getInjector().get(TriggerCalculationController) as unknown as {
    _startProgress(): void
  }
  univer.dispose()
  controller._startProgress = () => {}
}
