// SPDX-License-Identifier: Apache-2.0
// The office area's headless export routes (exports/types.ts): data only, loaded at startup.
import type { ExportArea } from './types'

export const OFFICE_EXPORTS: ExportArea = {
  name: 'office',
  routes: {},
  notes: [],
  load: () => import('./office'),
}
