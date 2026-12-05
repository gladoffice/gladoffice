// SPDX-License-Identifier: Apache-2.0
// The tool rail's groups and tools (docs/spec/image-editor.md, Tool rail and Code layout).
// The catalogue below is the spec's table: every tool's group, icon and name, in the rail's
// order. A tool shows only once it is registered: the frame's own tools here (`builtin`),
// the others by the packs (`src/packs/`) through `defineTool`, with their handler.
import type { Key } from '../i18n'
import {
  Bandage,
  Blend,
  Brush,
  Circle,
  CircleDashed,
  Crop,
  Droplet,
  Droplets,
  Eraser,
  Flame,
  Hand,
  Lasso,
  Magnet,
  Move,
  MoveUpRight,
  PaintBucket,
  Pencil,
  Pentagon,
  PenTool,
  Pipette,
  Slash,
  Square,
  SquareDashed,
  SquareRoundCorner,
  Stamp,
  Star,
  Sun,
  Triangle,
  TriangleDashed,
  Type,
  Wand,
  WandSparkles,
  ZoomIn,
  type IconNode,
} from '../vendor/lucide/icons'
import type { ToolFactory } from './context'
import { ContentFillIcon, PatchIcon, SpotHealIcon } from './heal-icons'

/** the rail's groups, in order, with the letter that chooses each */
export const GROUPS = [
  { id: 'move', letter: 'V' },
  { id: 'marquee', letter: 'M' },
  { id: 'lasso', letter: 'L' },
  { id: 'select', letter: 'W' },
  { id: 'crop', letter: 'C' },
  { id: 'eyedropper', letter: 'I' },
  { id: 'healing', letter: 'J' },
  { id: 'brush', letter: 'B' },
  { id: 'stamp', letter: 'S' },
  { id: 'eraser', letter: 'E' },
  { id: 'fill', letter: 'G' },
  { id: 'blur', letter: 'R' },
  { id: 'dodge', letter: 'O' },
  { id: 'text', letter: 'T' },
  { id: 'pen', letter: 'P' },
  { id: 'shapes', letter: 'U' },
  { id: 'hand', letter: 'H' },
  { id: 'zoom', letter: 'Z' },
] as const

export type GroupId = (typeof GROUPS)[number]['id']
export type Group = (typeof GROUPS)[number]

/** the view tools' groups: their letters choose them, but they sit in the status bar's zoom
 *  group, not on the rail (docs/spec/image-editor.md, Tool rail) */
export const VIEW_GROUPS: readonly GroupId[] = ['hand', 'zoom']

/** whether a rail group has a flyout: more than one tool, or Crop, whose flyout also lists
 *  Smart Upscale & Enhance… (docs/spec/image-editor.md, Smart Upscale & Enhance) */
export const hasFlyout = (g: { group: Group; tools: readonly unknown[] }): boolean =>
  g.tools.length > 1 || g.group.id === 'crop'

/** every tool of the series, in its group's order; its id is also its name key */
const CATALOGUE = {
  move: { group: 'move', icon: Move },
  selectRect: { group: 'marquee', icon: SquareDashed },
  selectEllipse: { group: 'marquee', icon: CircleDashed },
  lasso: { group: 'lasso', icon: Lasso },
  lassoPolygon: { group: 'lasso', icon: TriangleDashed },
  lassoMagnetic: { group: 'lasso', icon: Magnet },
  quickSelect: { group: 'select', icon: WandSparkles },
  selectColor: { group: 'select', icon: Wand },
  crop: { group: 'crop', icon: Crop },
  picker: { group: 'eyedropper', icon: Pipette },
  spotHeal: { group: 'healing', icon: SpotHealIcon },
  heal: { group: 'healing', icon: Bandage },
  patch: { group: 'healing', icon: PatchIcon },
  contentAwareFill: { group: 'healing', icon: ContentFillIcon },
  brush: { group: 'brush', icon: Brush },
  pencil: { group: 'brush', icon: Pencil },
  stamp: { group: 'stamp', icon: Stamp },
  eraser: { group: 'eraser', icon: Eraser },
  gradient: { group: 'fill', icon: Blend },
  bucket: { group: 'fill', icon: PaintBucket },
  blur: { group: 'blur', icon: Droplet },
  sharpen: { group: 'blur', icon: Triangle },
  smudge: { group: 'blur', icon: Droplets },
  dodge: { group: 'dodge', icon: Sun },
  burn: { group: 'dodge', icon: Flame },
  text: { group: 'text', icon: Type },
  pen: { group: 'pen', icon: PenTool },
  shapeRect: { group: 'shapes', icon: Square },
  shapeRounded: { group: 'shapes', icon: SquareRoundCorner },
  shapeEllipse: { group: 'shapes', icon: Circle },
  shapePolygon: { group: 'shapes', icon: Pentagon },
  shapeStar: { group: 'shapes', icon: Star },
  shapeLine: { group: 'shapes', icon: Slash },
  shapeArrow: { group: 'shapes', icon: MoveUpRight },
  hand: { group: 'hand', icon: Hand },
  zoomTool: { group: 'zoom', icon: ZoomIn },
} as const satisfies { [K in Key]?: { group: GroupId; icon: IconNode } }

export type ToolId = keyof typeof CATALOGUE

/** a tool's fixed facts: id, group, icon and name key */
export interface ToolInfo {
  id: ToolId
  group: GroupId
  icon: IconNode
  name: Key
}

/**
 * A registered tool: the frame's own (`builtin`, in `ImageEditor.svelte`), one whose
 * handler is made at once (`create`), or one whose module loads when it is first chosen
 * (`load`, e.g. the magnetic lasso).
 */
export type ToolDef = ToolInfo &
  ({ builtin: true } | { create: ToolFactory } | { load: () => Promise<ToolFactory> })

/** the rail icon of the tool `id` names, if it names one (a History step named after its tool) */
export const toolIcon = (id: string): IconNode | undefined =>
  Object.hasOwn(CATALOGUE, id) ? CATALOGUE[id as ToolId].icon : undefined

/** the catalogue's facts of a tool */
function toolInfo(id: ToolId): ToolInfo {
  const { group, icon } = CATALOGUE[id]
  return { id, group, icon, name: id }
}

/** a pack's tool: its catalogue facts and its handler, made at once or loaded on first use */
export function defineTool(
  id: ToolId,
  impl: { create: ToolFactory } | { load: () => Promise<ToolFactory> },
): ToolDef {
  return { ...toolInfo(id), ...impl }
}

/** the frame's own tools (docs/spec/image-editor.md, Tools; the Zoom and Content-aware fill tools) */
export const BUILTIN: readonly ToolDef[] = (
  [
    'move',
    'selectRect',
    'lasso',
    'selectColor',
    'picker',
    'patch',
    'contentAwareFill',
    'brush',
    'eraser',
    'smudge',
    'text',
    'hand',
    'zoomTool',
  ] as const
).map((id) => ({ ...toolInfo(id), builtin: true as const }))

export interface RailGroup {
  group: Group
  /** its registered tools, in the catalogue's order */
  tools: ToolDef[]
}

/** the groups that have a registered tool, in the rail's order (a later registration of an id wins) */
export function railGroups(defs: readonly ToolDef[]): RailGroup[] {
  const byId = new Map(defs.map((def) => [def.id, def]))
  const order = Object.keys(CATALOGUE) as ToolId[]
  return GROUPS.map((group) => ({
    group,
    tools: order.filter((id) => byId.get(id)?.group === group.id).map((id) => byId.get(id)!),
  })).filter((g) => g.tools.length > 0)
}
