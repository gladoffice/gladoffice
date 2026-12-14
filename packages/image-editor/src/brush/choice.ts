// SPDX-License-Identifier: Apache-2.0
// Choosing a brush (docs/spec/image-editor.md, Brush options UI › The preset picker, Brush
// settings › Head, Save as my brush…): a preset sets every field of the panel, the Size and
// Opacity last used with it in the session coming back with it; Modified and Reset compare
// with the preset; My brushes are the person's own presets in this browser. Loaded with the
// picker, the panel or the first `,` `.` key.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'
import {
  STROKE_FIELDS,
  brushDefaults,
  fieldValue,
  setValueAt,
  strokeMediaIds,
  valueAt,
  type BrushTool,
} from './fields'
import { loadBrushMedia } from './media'
import { BRUSH_PRESETS, presetById, toolPresetValues, type PresetValues } from './presets'

const STORE = 'gladoffice.image.brushes'
export const MAX_MY_BRUSHES = 50
/** the version of My brushes' stored form */
const VERSION = 1

/** a brush the person saved: its values are the op's own JSON of brush fields */
export interface MyBrush {
  id: string
  name: string
  values: PresetValues
}

/** `values` with only the brush's known fields, each of its type and within its range: stored data is never trusted */
function clean(values: unknown): PresetValues {
  const out = {}
  if (!values || typeof values !== 'object') return out
  for (const f of STROKE_FIELDS) {
    const v = valueAt(values, f.path)
    const ok =
      f.type === 'number'
        ? typeof v === 'number' && v >= f.min && v <= f.max
        : f.type === 'enum'
          ? f.values.includes(v as string)
          : typeof v === 'boolean'
    if (ok) setValueAt(out, f.path, v)
  }
  return out
}

/** My brushes as stored; a damaged store reads as none */
export function myBrushes(): MyBrush[] {
  try {
    const raw = JSON.parse(readLocalPref(STORE) ?? 'null') as {
      version?: unknown
      brushes?: unknown
    } | null
    if (raw?.version !== VERSION || !Array.isArray(raw.brushes)) return []
    return raw.brushes
      .filter(
        (b): b is MyBrush =>
          !!b && typeof b.id === 'string' && typeof b.name === 'string' && !!b.name.trim(),
      )
      .slice(0, MAX_MY_BRUSHES)
      .map((b) => ({ id: b.id, name: b.name.slice(0, 64), values: clean(b.values) }))
  } catch {
    return []
  }
}

function store(list: readonly MyBrush[]): void {
  writeLocalPref(STORE, JSON.stringify({ version: VERSION, brushes: list }))
}

/** a built-in preset's values or a saved brush's */
export function presetValues(id: string): PresetValues | undefined {
  return presetById(id)?.values ?? myBrushes().find((b) => b.id === id)?.values
}

/** a preset's name in UI language `code` (a saved brush's is the person's own) */
export function presetName(code: string, id: string): string {
  const preset = presetById(id)
  return preset ? lateText(code, preset.name) : (myBrushes().find((b) => b.id === id)?.name ?? id)
}

/** the Preset button's accessible name for a modified preset */
export const modifiedName = (code: string, name: string): string =>
  lateText(code, 'presetModifiedName', { name })

/** the presets in the picker's order: My brushes, then the built-ins */
export const presetOrder = (): string[] => [
  ...myBrushes().map((b) => b.id),
  ...BRUSH_PRESETS.map((p) => p.id),
]

/** the Size and Opacity last used with each tool's presets in this session */
const remembered = new Map<string, { size: number; opacity: number }>()

const toolOf = (ed: EditorState) => ed.tool as BrushTool

/** preset `id` as tool `tool` takes it: the tool's starting preset with its own values (the eraser's Round is hard) */
const toolPreset = (tool: BrushTool, id: string): PresetValues | undefined =>
  toolPresetValues(tool, id) ?? presetValues(id)

/** chooses preset `id` for the current brush tool: every field takes its values, Size and Opacity the ones last used with it */
export function choosePreset(ed: EditorState, id: string): void {
  const tool = toolOf(ed)
  const values = toolPreset(tool, id)
  if (!values) return
  const { brush } = ed
  remembered.set(`${tool}:${ed.brushPresets[tool]}`, { size: brush.size, opacity: brush.opacity })
  Object.assign(brush, brushDefaults(values), remembered.get(`${tool}:${id}`) ?? {})
  ed.brushPresets[tool] = id
  // its tip and paper load now, so the first stroke need not wait for them
  for (const media of strokeMediaIds(brush, ed.paper)) void loadBrushMedia(media).catch(() => {})
}

/** whether a field the tool uses differs from its preset's (Size and Opacity never count) */
export function isModified(ed: EditorState): boolean {
  const tool = toolOf(ed)
  const base = toolPreset(tool, ed.brushPresets[tool])
  if (!base) return false
  const want = brushDefaults(base)
  return STROKE_FIELDS.some(
    (f) =>
      f.path !== 'size' &&
      f.path !== 'opacity' &&
      f.tools.includes(tool) &&
      fieldValue(ed.brush, f.path) !== valueAt(want, f.path),
  )
}

/** back to the preset's values, Size and Opacity kept */
export function resetPreset(ed: EditorState): void {
  const tool = toolOf(ed)
  const base = toolPreset(tool, ed.brushPresets[tool])
  if (!base) return
  const { size, opacity } = ed.brush
  Object.assign(ed.brush, brushDefaults(base), { size, opacity })
}

/** the previous (−1) or next (1) preset in the picker's order (`,` and `.`) */
export function stepPreset(ed: EditorState, step: 1 | -1): void {
  const order = presetOrder()
  const at = order.indexOf(ed.brushPresets[toolOf(ed)])
  choosePreset(ed, order[(at + step + order.length) % order.length]!)
}

/** saves the current values as a brush named `name`, the tool's preset from now on; null when My brushes is full */
export function saveMyBrush(ed: EditorState, name: string): MyBrush | null {
  const list = myBrushes()
  if (list.length >= MAX_MY_BRUSHES || !name.trim()) return null
  const brush: MyBrush = {
    id: `mine-${Date.now().toString(36)}-${list.length}`,
    name: name.trim().slice(0, 64),
    values: clean(ed.brush),
  }
  store([brush, ...list])
  const tool = toolOf(ed)
  const { size, opacity } = ed.brush
  remembered.set(`${tool}:${ed.brushPresets[tool]}`, { size, opacity })
  ed.brushPresets[tool] = brush.id
  return brush
}

/** deletes a saved brush (a tool that had it chosen keeps its values, now Round's changes); its place, for `restoreMyBrush` */
export function deleteMyBrush(ed: EditorState, id: string): number {
  const list = myBrushes()
  const at = list.findIndex((b) => b.id === id)
  if (at >= 0) store(list.filter((b) => b.id !== id))
  for (const tool of ['brush', 'eraser', 'smudge'] as const)
    if (ed.brushPresets[tool] === id) ed.brushPresets[tool] = 'round'
  return at
}

/** puts a deleted brush back at its place (the row's Undo) */
export function restoreMyBrush(brush: MyBrush, at: number): void {
  const list = myBrushes().filter((b) => b.id !== brush.id)
  list.splice(Math.max(0, Math.min(at, list.length)), 0, brush)
  store(list.slice(0, MAX_MY_BRUSHES))
}
