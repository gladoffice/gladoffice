// SPDX-License-Identifier: Apache-2.0
// Image › Auto Enhance's pixel map (docs/spec/image-editor.md, Auto adjustments): the checked
// steps in their order, each the existing adjustment's or filter's own map: Reduce noise, then
// Levels' and Temperature/Tint's tables, then Unsharp mask. A filter definition, so the filter
// worker runs it and the filter dialog's session previews and applies it; its values come from
// `src/adjust/auto.ts`. Not a Filter menu row, and its AI op is `autoEnhance` (agent/auto.ts).
import {
  levelTables,
  neutralLevel,
  tables,
  temperatureTintTables,
  type Render,
} from '../adjust/maths'
import { blank } from '../pixels'
import { defineFilter } from './def'
import reduceNoise from './reduce-noise'
import unsharpMask from './unsharp-mask'

export default defineFilter({
  name: 'autoEnhance',
  defaults: () => ({
    noise: 0,
    black: 0,
    gamma: 1,
    white: 255,
    temperature: 0,
    tint: 0,
    amount: 0,
    radius: 1,
  }),
  // only for the preview on a scaled copy, which scales Unsharp mask's radius with it
  fields: [{ key: 'radius', kind: 'range', min: 0.1, max: 250, step: 0.1, px: true }],
  render: (v) => {
    const stages: Render[] = []
    if (v.noise > 0) stages.push(reduceNoise.render({ strength: v.noise, preserveDetails: 50 }))
    const n = neutralLevel()
    const tone = levelTables([{ ...n, black: v.black, gamma: v.gamma, white: v.white }, n, n, n])
    const cast = temperatureTintTables(v.temperature, v.tint)
    const [r, g, b] = tone.map((t, c) => t.map((x) => cast[c]![x]!))
    stages.push(tables(r!, g!, b!))
    if (v.amount > 0)
      stages.push(unsharpMask.render({ amount: v.amount, radius: v.radius, threshold: 2 }))
    return (src, dst, progress) => {
      let from = src
      stages.forEach((stage, i) => {
        const to = i === stages.length - 1 ? dst : blank(src.width, src.height)
        stage(from, to, progress && ((share) => progress((i + share) / stages.length)))
        from = to
      })
    }
  },
})
