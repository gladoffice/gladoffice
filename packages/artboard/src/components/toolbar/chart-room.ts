// SPDX-License-Identifier: Apache-2.0
import { LIMITS } from '../../export/glad-limits'
import { t } from '../../i18n'
import { toast } from '../overlays.svelte'

/** Whether a chart may grow to this many categories or series; when not, a toast says what it
 * holds. What a chart already has is never cut (docs/spec/editors/design-objects.md, Charts). */
export function chartHolds({ categories = 0, series = 0 }): boolean {
  if (categories <= LIMITS.chartCategories && series <= LIMITS.chartSeries) return true
  toast(t('A chart holds at most 1,000 categories and 255 series'))
  return false
}
