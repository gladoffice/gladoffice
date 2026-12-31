// SPDX-License-Identifier: Apache-2.0
/**
 * The auto adjustments as `image_apply` ops (docs/spec/image-editor.md, Auto adjustments): the
 * same analysis and pixel maps as Image › Auto Tone, Auto Color and Auto Enhance, so the app's
 * assistant, the CLI and MCP get the same result as the menu.
 */
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { en as late } from '../late/locales/en'
import type { LateKey } from '../late/strings.svelte'
import { analyse, autoColor, autoTone, enhanceValues, suggested, type StepId } from '../adjust/auto'
import { levelTables, tables, type Render } from '../adjust/maths'
import autoEnhanceFilter from '../filters/auto-enhance'
import type { FilterDef, FilterValues } from '../filters/def'
import type { filterWhole } from '../outside'
import type { ApplyEnv } from './apply'
import type { Field, OpDef } from './catalog'
import { int, LAYER } from './fields'
import { LOOK_OP, lookOp } from './look'

const STRENGTH = int(
  0,
  100,
  'percent; 0 leaves the step out; default 100 where it is needed, else 0',
)
const STEP_IDS: readonly StepId[] = ['noise', 'tone', 'color', 'sharpen']

export const AUTO_OPS: OpDef[] = [
  {
    op: 'autoTone',
    group: 'adjust',
    name: 'autoTone',
    note: "Image › Auto Tone: Levels from the layer's histogram (0.1 % clipped at each end, the same points for every channel, a gamma toward mid grey); no colour shift; inside the selection",
    fields: { layer: LAYER },
  },
  {
    op: 'autoColor',
    group: 'adjust',
    name: 'autoColor',
    note: "Image › Auto Color: neutralises the colour cast (each channel's gain from the mid-tones), then Auto Tone's contrast; inside the selection",
    fields: { layer: LAYER },
  },
  {
    op: 'autoEnhance',
    group: 'adjust',
    name: 'autoEnhance',
    note: 'Image › Auto Enhance: measures exposure, colour cast, noise and softness, then runs Reduce noise → Levels → Temperature/Tint → Unsharp mask where needed, as one step. analyse returns the findings and planned values and changes nothing',
    fields: {
      analyse: { type: 'boolean', description: 'only report the findings and planned values' },
      steps: {
        type: 'object',
        fields: Object.fromEntries(STEP_IDS.map((id) => [id, STRENGTH])) as Record<string, Field>,
        description: 'strength per step: noise, tone, color, sharpen',
      },
      layer: LAYER,
    },
    examples: ['{"op":"autoEnhance","analyse":true}', '{"op":"autoEnhance","steps":{"sharpen":0}}'],
  },
]
const AUTO_OP_NAMES: ReadonlySet<string> = new Set(AUTO_OPS.map((d) => d.op))

/** what an op that renders on the active layer gets from `image_apply` */
export interface RenderHelpers {
  pick(): void
  needPixels(editing?: boolean): void
  /** what the render runs on: the whole layer, or null, its canvas part (src/outside.ts, filterWhole) */
  whole(filter?: FilterDef, values?: FilterValues): ReturnType<typeof filterWhole>
  /** `render` on the active layer inside the selection, a step named `label` */
  renderOn(label: Key, render: Render, whole?: ReturnType<typeof filterWhole>): void
  /** a dictionary string and a late one in the user's language: new layers' names */
  name(key: Key): string
  late(key: LateKey): string
  /** `ApplyEnv.filter`: a filter run off the page */
  filter?: ApplyEnv['filter']
}

async function autoOp(doc: PictureDoc, def: OpDef, raw: Record<string, unknown>, h: RenderHelpers) {
  // analyse reads a layer without making it the active one (it changes nothing)
  const was = { active: doc.active, target: doc.target }
  h.pick()
  const at = `#${doc.active}`
  if (def.op !== 'autoEnhance') {
    h.needPixels()
    const levels = (def.op === 'autoTone' ? autoTone : autoColor)(doc.layer.pixels, doc.selection)
    const [r, g, b] = levelTables(levels)
    h.renderOn(def.name, tables(r, g, b))
    return `${def.op} on ${at}: levels ${JSON.stringify(levels)}`
  }
  h.needPixels(!raw.analyse)
  const plan = analyse(doc.layer.pixels, doc.selection)
  if (raw.analyse) Object.assign(doc, was)
  const strengths = { ...suggested(plan), ...(raw.steps as Partial<Record<StepId, number>>) }
  const values = enhanceValues(plan, strengths)
  const findings = plan.steps
    .map(
      (s) =>
        `${s.id}: ${late[s.finding]}${strengths[s.id] ? ` (strength ${strengths[s.id]})` : ''}`,
    )
    .join('; ')
  if (raw.analyse)
    return `autoEnhance analysis of ${at}: ${findings}; measures ${JSON.stringify(plan.measures)}; values ${JSON.stringify(values)}`
  if (h.filter) {
    // the app: in the filter worker, as the dialog's OK, so the page stays free meanwhile
    const whole = h.whole()
    const src = whole?.pixels ?? doc.layer.pixels
    const result = await h.filter('auto-enhance', values, src)
    h.renderOn(def.name, (_, dst) => dst.data.set(result.data), whole)
  } else h.renderOn(def.name, autoEnhanceFilter.render(values))
  return `autoEnhance on ${at}: ${findings}`
}

/** the runner of an op that renders on the active layer: an auto adjustment or applyLook */
export const renderOpOf = (op: string) =>
  AUTO_OP_NAMES.has(op) ? autoOp : op === LOOK_OP ? lookOp : null
