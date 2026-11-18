// SPDX-License-Identifier: Apache-2.0
// The svg area's headless export routes (exports/types.ts): data only, loaded at startup.
import type { ExportArea } from './types'

export const SVG_EXPORTS: ExportArea = {
  name: 'svg',
  routes: {},
  notes: [],
  load: () => import('./svg'),
}
