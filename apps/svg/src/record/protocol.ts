// SPDX-License-Identifier: Apache-2.0
// What the content page `svg-record` answers (docs/spec/svg-record.md): plain values, used only
// after every field is checked here. Bundled into the page too.

export const RECORDED = 'gladoffice-svg-recorded'
/** ties an element of the recorded page to its layer */
export const LAYER_KEY = 'data-glad-layer'

export const RECORD_FPS = 30
/** 20 seconds: a loop of up to 13 s is seen once and half again */
export const RECORD_FRAMES = 601
/** the most elements a script may add; the later ones are left out */
export const MAX_ADDED = 1000
/** the most numbers a recording may hold: a few hundred MB while it is fitted */
export const MAX_VALUES = 20_000_000
/** a recording that takes longer than this ends where it is */
export const PATIENCE = 15_000
/**
 * how long the page is waited for: less than the 30 s an assistant's call may be silent
 * (agent-rpc.md, Long calls). A script that never returns holds up this timer too where the
 * browser runs the frame in the app's process: a loop ends after 5 s (svg-record.md)
 */
export const RECORD_WAIT = 25_000

export const frameMs = (frame: number) => Math.round((frame * 1000) / RECORD_FPS)

/** where a sample's numbers are; 0 to 5 are the element's matrix in its parent, a to f */
export const AT = { opacity: 6, strokeWidth: 7, dashOffset: 8, fill: 9, stroke: 13 } as const
const NUMBERS = 17
/** the alpha of a paint that is no plain colour */
export const NO_COLOR = -1

/** An element at one frame, as the browser computes it. */
export interface Sample {
  n: number[]
  dash: string
  /** a shape's outline from its own place (`x`, `y`, a centre, a line's first end); else '' */
  d: string
}

/** The sample of an element that is not there. */
export const unseen = (sample: Sample): Sample => ({
  ...sample,
  n: sample.n.map((value, at) => (at === AT.opacity ? 0 : value)),
})

/** A sample after another: `d` is null where the outline is still the one before. */
export type NextSample = Omit<Sample, 'd'> & { d: string | null }

export interface Recorded {
  key: string
  /** before the script ran; null: the script added it */
  base: Sample | null
  /** a sample per frame, the first one whole; 0: the same as the frame before */
  samples: Array<NextSample | 0>
}

/** An element the script added: its markup when it was first seen, its place then. */
export interface Added {
  markup: string
  parent: string | null
  /** the layer it lies under; null: on top */
  before: string | null
}

/** What a recording cannot keep, or can only keep as it happened to be this once. */
export const LOSSES = ['pointer', 'random', 'other', 'many', 'error'] as const
export type Loss = (typeof LOSSES)[number]

export interface Recording {
  elements: Recorded[]
  added: Added[]
  losses: Loss[]
}

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isKey = (value: unknown): value is string | null => value === null || isText(value)

const isNext = (value: unknown): value is NextSample =>
  isObj(value) &&
  Array.isArray(value.n) &&
  value.n.length === NUMBERS &&
  value.n.every((entry) => Number.isFinite(entry)) &&
  isText(value.dash) &&
  isKey(value.d)
const isSample = (value: unknown): value is Sample => isNext(value) && value.d !== null

/** The page's answer, or null: the file's script runs in that page and may answer for it. */
export function asRecording(value: unknown): Recording | null {
  if (!isObj(value) || !Array.isArray(value.elements) || !Array.isArray(value.added)) return null
  const { losses } = value
  const frames = (value.elements[0] as Partial<Recorded> | undefined)?.samples?.length ?? 1
  const elements = value.elements.every(
    (entry) =>
      isObj(entry) &&
      isText(entry.key) &&
      (entry.base === null || isSample(entry.base)) &&
      Array.isArray(entry.samples) &&
      entry.samples.length === frames &&
      isSample(entry.samples[0]) &&
      entry.samples.every((sample) => sample === 0 || isNext(sample)),
  )
  const added = value.added.every(
    (entry) => isObj(entry) && isText(entry.markup) && isKey(entry.parent) && isKey(entry.before),
  )
  if (!elements || !added || frames > RECORD_FRAMES || value.added.length > MAX_ADDED) return null
  return {
    elements: value.elements as Recorded[],
    added: value.added as Added[],
    losses: LOSSES.filter((loss) => Array.isArray(losses) && losses.includes(loss)),
  }
}
