// SPDX-License-Identifier: Apache-2.0
import { Quantity, type Univer } from '@univerjs/core'
import { TriggerCalculationController } from '@univerjs/sheets-formula'

// Univer bug: a calculation that starts sets a 1 s timer for its progress label, cleared only
// when the calculation ends, and the controller's dispose leaves it pending. A workbook closed
// within that second then has the timer call the disposed LocaleService and throw. The timer
// is out of reach, so the progress label it would start is switched off for this instance.
export function disposeUniver(univer: Univer): void {
  const controller = univer
    .__getInjector()
    .get(TriggerCalculationController, Quantity.OPTIONAL) as unknown as {
    _startProgress(): void
  } | null
  if (controller) controller._startProgress = () => {}
  univer.dispose()
}
