// SPDX-License-Identifier: Apache-2.0
// The audio area's headless export routes (exports/types.ts): data only, loaded at startup.
import type { ExportArea } from './types'

export const AUDIO_EXPORTS: ExportArea = {
  name: 'audio',
  routes: {},
  notes: [],
  load: () => import('./audio'),
}
