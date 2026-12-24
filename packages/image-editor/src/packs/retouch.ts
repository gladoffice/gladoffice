// SPDX-License-Identifier: Apache-2.0
// The retouch pack (package C): Clone stamp, Healing brush, Spot healing brush
// (docs/spec/image-editor.md, Retouch tools). Each tool loads when it is first chosen.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'
import { onUse } from './load'

export const retouch: Pack = {
  tools: [
    defineTool('spotHeal', { load: () => onUse().then((m) => m.spotHeal()) }),
    defineTool('heal', { load: () => onUse().then((m) => m.heal()) }),
    defineTool('stamp', { load: () => onUse().then((m) => m.stamp()) }),
  ],
  commands: [],
  panels: [],
}
