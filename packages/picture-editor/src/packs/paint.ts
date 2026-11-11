// SPDX-License-Identifier: Apache-2.0
// The paint pack (package B): Paint bucket, Gradient, Shapes, Blur, Sharpen, Dodge, Burn
// (docs/spec/picture-editor.md, Paint tools).
import { bucket } from '../tools/bucket.svelte'
import type { Pack } from '../tools/context'
import { blur, sharpen } from '../tools/focus.svelte'
import { gradient } from '../tools/gradient.svelte'
import { defineTool } from '../tools/registry'
import { SHAPES, shape } from '../tools/shapes.svelte'
import { burn, dodge } from '../tools/tone.svelte'

export const paint: Pack = {
  tools: [
    defineTool('gradient', { create: gradient }),
    defineTool('bucket', { create: bucket }),
    defineTool('blur', { create: blur }),
    defineTool('sharpen', { create: sharpen }),
    defineTool('dodge', { create: dodge }),
    defineTool('burn', { create: burn }),
    ...SHAPES.map((id) => defineTool(id, { create: shape(id) })),
  ],
  commands: [],
  panels: [],
}
