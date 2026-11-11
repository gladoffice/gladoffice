// SPDX-License-Identifier: Apache-2.0
// The retouch pack (package C): Clone stamp, Healing brush, Spot healing brush
// (docs/spec/picture-editor.md, Retouch tools). Each tool loads when it is first chosen.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'

export const retouch: Pack = {
  tools: [
    defineTool('spotHeal', { load: () => import('../tools/spot-heal').then((m) => (ctx) => m.spotHeal(ctx)) }),
    defineTool('heal', { load: () => import('../tools/heal').then((m) => m.heal) }),
    defineTool('stamp', { load: () => import('../tools/stamp').then((m) => m.stamp) }),
  ],
  commands: [],
  panels: [],
}
