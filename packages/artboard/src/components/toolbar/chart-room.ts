// SPDX-License-Identifier: Apache-2.0
import { LIMITS } from '../../export/glad-limits'
import { t } from '../../i18n'
import { toast } from '../overlays.svelte'
import { ui } from '../uiState.svelte'

/** the rows of an Excel sheet under the header row; Excel's most series are 255, as ours
 * (support.microsoft.com, Excel specifications and limits) */
const EXCEL_ROWS = 1_048_575

/** Whether a chart may grow to this many categories or series; when not, a toast says what it
 * holds. What a chart already has is never cut (docs/spec/editors/design-objects.md, Charts). */
export function chartHolds({ categories = 0, series = 0 }): boolean {
  const rows = ui.pptx ? EXCEL_ROWS : LIMITS.chartCategories
  if (categories <= rows && series <= LIMITS.chartSeries) return true
  toast(
    ui.pptx
      ? t('A PowerPoint chart holds at most 1,048,575 categories and 255 series')
      : t('A chart holds at most 1,000 categories and 255 series'),
  )
  return false
}
