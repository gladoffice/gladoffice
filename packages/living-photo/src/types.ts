// SPDX-License-Identifier: Apache-2.0
// Living Photo's data model, defaults and presets (docs/spec/living-photo.md, 2). The
// document stores only this: never shader code. Pure: no DOM.

/** what a picture element stores (`ImageElement.living`) */
export interface LivingPhoto {
  v: 1
  /** sparkles and grain; an integer ≥ 0 */
  seed: number
  /** at most one layer per kind; composited in LAYER_ORDER whatever their order here */
  layers: LivingLayer[]
  /** data:image/png RGBA, long side ≤ 1024, uncropped photo coordinates: R water, G sky, B freeze, A near/far hints (brush.ts) */
  masks?: string
  /** 0–1 of the photo's height (uncropped); absent: 0.5 */
  horizon?: number
  /** 0–1 of the photo (uncropped); null: the user confirmed there is no sun; absent: unknown */
  sun?: [number, number] | null
}

export type WaterMode = 'waves' | 'ripples' | 'flow'

export type LivingLayer =
  | {
      kind: 'water'
      mode: WaterMode
      amount: number
      speed: number
      scale: number
      /** flow mode: the direction the water runs, degrees, 0 = to the right, 90 = down */
      angle?: number
    }
  | { kind: 'clouds'; amount: number; speed: number; drift: number }
  | { kind: 'glow'; amount: number }
  | { kind: 'rays'; amount: number }
  | { kind: 'sparkle'; amount: number; count: number }
  | { kind: 'fog'; amount: number }
  | { kind: 'depth'; amount: number }
  | { kind: 'push'; amount: number }
  | { kind: 'grade'; vignette: number; grain: number }

export type LayerKind = LivingLayer['kind']

/** the order layers are composited in */
export const LAYER_ORDER: readonly LayerKind[] = [
  'water',
  'clouds',
  'glow',
  'rays',
  'sparkle',
  'fog',
  'depth',
  'push',
  'grade',
]

/** every layer kind at its defaults (spec 2) */
export const DEFAULT_LAYERS: { readonly [K in LayerKind]: Extract<LivingLayer, { kind: K }> } = {
  water: { kind: 'water', mode: 'waves', amount: 0.6, speed: 1, scale: 1, angle: 0 },
  clouds: { kind: 'clouds', amount: 0.6, speed: 1, drift: 0 },
  glow: { kind: 'glow', amount: 0.5 },
  rays: { kind: 'rays', amount: 0.4 },
  sparkle: { kind: 'sparkle', amount: 0.5, count: 1200 },
  fog: { kind: 'fog', amount: 0.3 },
  depth: { kind: 'depth', amount: 0.4 },
  push: { kind: 'push', amount: 0.4 },
  grade: { kind: 'grade', vignette: 0.3, grain: 0.15 },
}

/** numeric ranges `cleanLiving` clamps to: [min, max] */
export const RANGES = {
  amount: [0, 1],
  speed: [0.25, 4],
  scale: [0.5, 2],
  angle: [-360, 360],
  count: [0, 3000],
  vignette: [0, 1],
  grain: [0, 1],
  drift: [0, 1],
} as const

/** the loop's period: the `living-photo` step's duration, ms */
export const PERIOD = { default: 15000, min: 4000, max: 60000 } as const

/** the loop lengths the panel offers, ms */
export const PERIOD_CHOICES = [8000, 10000, 15000, 20000, 30000] as const

/** the masks' long side, px, and the largest data URL accepted, bytes */
export const MASK_SIDE = 1024
export const MASK_MAX_BYTES = 2 * 1024 * 1024

/** at most this many living pictures play live at once; the rest show their still */
export const MAX_LIVE = 6

export type PresetId = 'sea' | 'lake' | 'river' | 'sky' | 'night'

/** the presets' layers; 'custom' is any other set (spec 2) */
export const PRESETS: { readonly [P in PresetId]: readonly LayerKind[] } = {
  sea: ['water', 'clouds', 'glow', 'rays', 'sparkle', 'push', 'grade'],
  lake: ['water', 'clouds', 'glow', 'push'],
  river: ['water', 'clouds', 'push'],
  sky: ['clouds', 'glow', 'rays', 'push'],
  night: ['sparkle', 'push', 'grade'],
}

/** a preset's water mode (lake: ripples, river: flow, else waves) */
export const PRESET_WATER: { readonly [P in PresetId]?: WaterMode } = {
  sea: 'waves',
  lake: 'ripples',
  river: 'flow',
}

/** the layers that need a sun (disabled with "No sun found" without one) */
export const SUN_LAYERS: readonly LayerKind[] = ['glow', 'rays']

/**
 * What the runtime draws (plan.ts `livingPlan`): compact, serializable (it travels into
 * exported HTML in phase 1b) and enough to draw every frame without the document.
 */
export interface LivingPlan {
  /** the photo: a URL the runtime can load (data URL, blob URL or an exported file) */
  src: string
  /** the masks PNG, or absent: defaults from the horizon */
  m?: string
  /** the crop shown, in uncropped photo coordinates 0–1: x, y, w, h */
  cr: [number, number, number, number]
  /** horizon 0–1, sun (x, y) 0–1 or null */
  hz: number
  sun: [number, number] | null
  /** the period and the still's offset, ms */
  d: number
  st: number
  /** the seed */
  sd: number
  /** the periods it plays (a bounded loop); absent: endless */
  r?: number
  /** the layers present, by kind, at their cleaned values */
  l: Partial<{ [K in LayerKind]: Extract<LivingLayer, { kind: K }> }>
}

/** what `livingPlan` needs besides the element's `living` */
export interface PlanInput {
  src: string
  /** the crop rectangle in uncropped photo coordinates 0–1; absent: the whole photo */
  crop?: [number, number, number, number]
  /** the step's duration (the period), ms */
  period: number
  /** the step's `still` param, ms */
  still?: number
  /** a seed when `living.seed` is absent (artboard: fnv1a of the element's id) */
  seed: number
  /** a bounded loop's number of periods */
  repeat?: number
}

/** the runtime (runtime.ts `livingRuntime`; spec 3.1) */
export interface LivingRuntime {
  /** load the photo and masks once per plan source; resolves false without WebGL */
  prepare(plan: LivingPlan): Promise<boolean>
  /**
   * A canvas over `box` drawing the loop for the step's clock, `local` ms into it: the clock
   * is a Web Animation on the canvas (the player pauses, seeks and cancels it); `u` removes
   * it. Nothing to animate (empty `a`) when WebGL is missing.
   */
  mount(
    box: HTMLElement,
    plan: LivingPlan,
    local: number,
    paused: boolean,
  ): { a: Animation[]; u: () => void }
  /** the frame `t` ms into the loop at w × h output px; null without WebGL */
  frame(plan: LivingPlan, w: number, h: number, t: number): Promise<ImageBitmap | null>
  /** the still (`plan.st` ms in) as a data URL (JPEG; WebP or PNG for a see-through photo), cached by plan and size; null without WebGL */
  still(plan: LivingPlan, w: number, h: number): Promise<string | null>
  /** drop every texture and the shared context */
  dispose(): void
}
