// SPDX-License-Identifier: Apache-2.0
/**
 * Ready at the first click (docs/spec/editors/spreadsheet.md): Univer starts some of its
 * controllers only at its Steady stage, which it sets 3 s after the grid first draws (the
 * Format Painter, the fill handle, the clipboard permission checks, find and replace, the
 * drawing menus, data validation's fill). Sheets sets that stage as soon as the grid has
 * drawn, so a click right after opening finds them in place.
 */
import { LifecycleService, LifecycleStages } from '@univerjs/core'
import type { UniverRuntime } from './univer-state'

type Lifecycle = Pick<LifecycleService, 'stage' | 'onStage'>

/**
 * Sets the Steady stage once the grid has drawn (at once when it has). A workbook without
 * a grid never draws and stays where it is; Univer's own timer later sets the same stage,
 * which changes nothing.
 */
export function steadyAfterFirstDraw(lifecycle: Lifecycle): void {
  const steady = () => {
    if (lifecycle.stage < LifecycleStages.Steady) lifecycle.stage = LifecycleStages.Steady
  }
  if (lifecycle.stage >= LifecycleStages.Rendered) steady()
  else
    void lifecycle.onStage(LifecycleStages.Rendered).then(steady, () => {
      // the workbook closed before it drew
    })
}

export const runtimeLifecycle = (runtime: UniverRuntime): Lifecycle =>
  runtime.univer.__getInjector().get(LifecycleService)
