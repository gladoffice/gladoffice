// SPDX-License-Identifier: Apache-2.0
// The design area's headless export routes (exports/types.ts): data only, loaded at startup.
import type { ExportArea } from './types'

export const DESIGN_EXPORTS: ExportArea = {
  name: 'design',
  routes: {},
  notes: [],
  load: () => import('./design'),
}
