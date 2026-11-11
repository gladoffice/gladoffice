// SPDX-License-Identifier: Apache-2.0
// The retouch pack (package C): Clone stamp, Healing brush, Spot healing brush
// (docs/spec/picture-editor.md, Retouch tools).
import type { Pack } from '../tools/context'
import { heal } from '../tools/heal'
import { defineTool } from '../tools/registry'
import { spotHeal } from '../tools/spot-heal'
import { stamp } from '../tools/stamp'

export const retouch: Pack = {
  tools: [
    defineTool('spotHeal', { create: (ctx) => spotHeal(ctx) }),
    defineTool('heal', { create: heal }),
    defineTool('stamp', { create: stamp }),
  ],
  commands: [],
  panels: [],
}
