// SPDX-License-Identifier: Apache-2.0
// The Living Photo panel's edits (docs/spec/living-photo.md, 2 and 4.2): each is one
// `updateElements` on the picture, so one undo step, or part of a slider's
// gesture. The picture's `living` and its `living-photo` clock step change together.
import {
  DEFAULT_LAYERS,
  LAYER_ORDER,
  PERIOD,
  PRESETS,
  presetLayers,
  type LayerKind,
  type LivingLayer,
  type LivingPhoto,
  type PresetId,
} from '@gladoffice/living-photo'
import { effectsOf, freshEffect, nextOrder, setEffects } from '../../../animation/effects'
import { isLiving, livingSeed } from '../../../animation/living'
import { editor, findElement } from '../../../store/editorStore.svelte'
import type { ImageElement } from '../../../types'
import { forEachElement } from '../../../utils/pages'
import { isVideo } from '../../../video/model'
import { ambienceOf } from './ambience'

export type PresetChoice = PresetId | 'custom'

/** the preset select's options, in the spec's order */
export const PRESET_CHOICES: { value: PresetChoice; label: string }[] = [
  { value: 'sea', label: 'Sea' },
  { value: 'lake', label: 'Lake' },
  { value: 'river', label: 'River' },
  { value: 'sky', label: 'Sky only' },
  { value: 'night', label: 'Night sky' },
  { value: 'custom', label: 'Custom' },
]

const ordered = (layers: readonly LivingLayer[]) =>
  JSON.stringify(
    [...layers].sort((a, b) => LAYER_ORDER.indexOf(a.kind) - LAYER_ORDER.indexOf(b.kind)),
  )

/** the preset the layers are, at its defaults; any change makes them Custom */
export function presetOf(layers: readonly LivingLayer[]): PresetChoice {
  const mine = ordered(layers)
  for (const id of Object.keys(PRESETS) as PresetId[])
    if (ordered(presetLayers(id)) === mine) return id
  return 'custom'
}

/** the picture the panel edits, if it is still an image with a photo on the page */
export function livingPicture(id: string | null): ImageElement | undefined {
  const el = id ? findElement(editor.page, id) : undefined
  return el?.type === 'image' && el.src ? el : undefined
}

/** a fresh Living Photo for a picture: the `sea` preset and the picture's own seed */
const freshLiving = (id: string): LivingPhoto => ({
  v: 1,
  seed: livingSeed(id),
  layers: presetLayers('sea'),
})

/** the clock step, added with the default period when the picture has none */
function ensureStep(el: ImageElement, order: number) {
  const effects = effectsOf(el)
  if (effects.some((a) => a.effect === 'living-photo')) return
  setEffects(el, [...effects, freshEffect('living-photo', order, 'loop')])
}

/**
 * Change the picture's Living Photo (created with `sea` when it has none, and its clock step
 * added): one undo step, or part of the open gesture.
 */
export function editLiving(id: string, fn: (living: LivingPhoto) => void) {
  const order = nextOrder(editor.page.elements)
  editor.updateElements([id], (el) => {
    if (el.type !== 'image') return
    el.living ??= freshLiving(el.id)
    fn(el.living)
    ensureStep(el, order)
  })
}

/** a preset's layers; Custom keeps what is there */
export function applyPreset(id: string, preset: PresetChoice) {
  if (preset === 'custom') return
  editLiving(id, (living) => void (living.layers = presetLayers(preset)))
}

/** a layer on (at its defaults) or off */
export function toggleLayer(id: string, kind: LayerKind, on: boolean) {
  editLiving(id, (living) => {
    const rest = living.layers.filter((l) => l.kind !== kind)
    living.layers = on ? [...rest, { ...DEFAULT_LAYERS[kind] } as LivingLayer] : rest
  })
}

/** one value of a layer; GestureSlider holds a slider's gesture */
export function setLayerValue(id: string, kind: LayerKind, key: string, value: number | string) {
  editLiving(id, (living) => {
    const layer = living.layers.find((l) => l.kind === kind) as Record<string, unknown> | undefined
    if (layer) layer[key] = value
  })
}

/** the loop's length: the clock step's duration */
export function setPeriod(id: string, ms: number) {
  const order = nextOrder(editor.page.elements)
  const d = Math.min(PERIOD.max, Math.max(PERIOD.min, ms))
  editor.updateElements([id], (el) => {
    if (el.type !== 'image') return
    el.living ??= freshLiving(el.id)
    ensureStep(el, order)
    const effects = effectsOf(el).map((a) =>
      a.effect === 'living-photo' ? { ...a, duration: d } : a,
    )
    setEffects(el, effects)
  })
}

/** the seed: a whole number ≥ 0 */
export function setSeed(id: string, seed: number) {
  const n = Math.max(0, Math.floor(Number.isFinite(seed) ? seed : 0))
  editLiving(id, (living) => void (living.seed = n))
}

/** a new random seed (the user asked for another one: not a deterministic draw) */
export const shuffledSeed = () => Math.floor(Math.random() * 2 ** 31)

/**
 * Remove Living Photo: `living` and the clock step go in one undo step, and with the page's
 * last living picture its sound (docs/spec/living-photo.md, 4.5)
 */
export function removeLiving(id: string) {
  const at = editor.pageIndex
  editor.mapDocument((doc) => {
    const page = doc.pages[at]!
    const el = findElement(page, id)
    if (el?.type !== 'image') return
    delete el.living
    setEffects(
      el,
      effectsOf(el).filter((a) => a.effect !== 'living-photo'),
    )
    let left = false
    forEachElement(page, (other) => void (left ||= isLiving(other)))
    const sound = ambienceOf(page)
    if (sound && !left && !isVideo(doc)) page.elements = page.elements.filter((e) => e !== sound)
  })
}

/** the clock step's period, or the default */
export const periodOf = (el: ImageElement) =>
  effectsOf(el).find((a) => a.effect === 'living-photo')?.duration ?? PERIOD.default
