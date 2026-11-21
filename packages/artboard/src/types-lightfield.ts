// SPDX-License-Identifier: Apache-2.0
// A light field's records (types.ts re-exports them; docs/spec/video.md, 14): glowing
// strands, dust and glows in 3D, a perspective camera, bloom and keyframes. Data only: the
// shapes come from a fixed set of formulas (lightfield/forms.ts), never from a document's code.
import type { ElementBase } from './types'

/** the formula a strands layer draws its strands with (docs/spec/video.md, 14, Forms) */
export type StrandForm = 'ribbon' | 'tunnel' | 'vortex' | 'rings' | 'grid'

/** where a dust layer's specks lie */
export type DustShape = 'sphere' | 'shell' | 'disc' | 'burst'

/**
 * One layer of a light field. Every numeric field is optional: absent, it takes the kind's
 * default (lightfield/params.ts LAYER_PARAMS); which fields a kind and form read is listed
 * there. World units: 1 unit at the camera's target, from the default camera, is 1 px of a
 * 1080 px high frame.
 */
export interface FieldLayer {
  kind: 'strands' | 'dust' | 'glow'
  /** strands: the formula (absent ribbon) */
  form?: StrandForm
  /** dust: where the specks lie (absent sphere) */
  shape?: DustShape
  /** 1 to 8 colours (#rrggbb), spread over the strands or specks; a glow takes the first */
  colors?: string[]
  /** the layer is not drawn */
  hidden?: true
  // the numbers (lightfield/params.ts LAYER_PARAMS has each one's range, default and use)
  count?: number
  points?: number
  length?: number
  reveal?: number
  amp?: number
  freq?: number
  phase?: number
  flow?: number
  phaseSpread?: number
  spread?: number
  twist?: number
  spin?: number
  turn?: number
  radius?: number
  depth?: number
  tilt?: number
  wobble?: number
  stagger?: number
  gather?: number
  blast?: number
  twinkle?: number
  size?: number
  width?: number
  alpha?: number
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
}

/** the field's camera: where it is, the point it looks at, its lens and its roll */
export interface FieldCamera {
  x?: number
  y?: number
  z?: number
  /** the point looked at */
  tx?: number
  ty?: number
  tz?: number
  /** vertical field of view, degrees */
  fov?: number
  /** degrees about the line of sight, clockwise */
  roll?: number
  /** depth of field: the distance from the camera that is sharp, units (absent 1400) */
  focus?: number
  /**
   * depth of field: the blur, in px of a 1080 px frame, of light far behind the focus; light
   * nearer than the focus blurs more (absent 0: everything sharp)
   */
  aperture?: number
}

/** a keyframe of one number: its value `at` ms on the element's clock */
export interface FieldKey {
  at: number
  value: number
  /** the easing from this key to the next (an easing id, animation/easing.ts); absent linear */
  ease?: string
}

/** a light field: what the element draws for each moment of its clock */
export interface LightField {
  /** the seed of every random choice (absent 1) */
  seed?: number
  /** ms on the element's clock that static exports and the picture show (absent 0) */
  still?: number
  /** a colour under the light (#rrggbb); absent: see-through */
  background?: string
  camera?: FieldCamera
  /**
   * how the light is laid down: `light` (absent) adds up and blooms, for a dark ground;
   * `ink` is drawn normal-over with its alpha capped and no bloom, for a pale ground
   */
  blend?: 'light' | 'ink'
  /** at most 8 layers, drawn in order, added together (light adds) */
  layers: FieldLayer[]
  /** the glow around bright light, 0 to 4 (absent 1) */
  bloom?: number
  /** every layer's light times this, 0 to 8 (absent 1) */
  exposure?: number
  /** a white flash over the whole field, 0 to 1 (absent 0) */
  flash?: number
  /**
   * keyframes by the number's path: `camera.z`, `bloom`, `exposure`, `flash`,
   * `layers.0.amp` …; between two keys the number eases, before the first and after the
   * last it holds
   */
  keys?: Record<string, FieldKey[]>
}

/**
 * a light field (docs/spec/video.md, 14): glowing strands, dust and glows in 3D drawn for
 * each moment of its clock, in a video; a picture of its `still` moment everywhere else
 */
export interface LightFieldElement extends ElementBase {
  type: 'lightfield'
  field: LightField
  /** a PNG of the `still` moment, drawn by the editor: what pictures-only exports show */
  poster?: string
  /** what the poster was drawn from (`lightfield/poster.ts posterKey`); another: stale */
  posterOf?: string
}
