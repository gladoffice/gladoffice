// SPDX-License-Identifier: Apache-2.0
// The image area's headless export routes (exports/types.ts): data only, loaded at startup.
import type { ExportArea } from './types'

export const IMAGE_EXPORTS: ExportArea = {
  name: 'image',
  routes: {},
  notes: [],
  load: () => import('./image'),
}
