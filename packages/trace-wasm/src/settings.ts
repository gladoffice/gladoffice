// SPDX-License-Identifier: Apache-2.0
// Trace image settings and the preset of each picture kind (docs/spec/svg-editor.md,
// Trace image › Settings).
import type { ImageKind, Rgb } from './types'

export interface TraceSettings {
  /** the picture kind whose pre-pass runs */
  preset: ImageKind
  mode: 'color' | 'bw'
  /** 0 = automatic; 2–32 fixed */
  colors: number
  /** 0–100: smaller regions survive as detail grows */
  detail: number
  /** 0–100: curve simplification */
  smoothness: number
  corners: 'smooth' | 'auto' | 'sharp'
  layers: 'stacked' | 'cutout'
  ignoreBackground: 'off' | 'color' | 'subject'
  draw: 'fill' | 'stroke' | 'centerline'
  perfectShapes: boolean
  gradients: boolean
  quality: 'low' | 'medium' | 'high'
  /** custom palette: snap clusters to it (within ΔE 12) or use only it */
  palette: { colors: Rgb[]; strict: boolean } | null
  /** decimals of the path coordinates */
  decimals: number
  /** nodes above which the dialog warns */
  nodeWarning: number
}

/** The long edge each quality traces at */
export const QUALITY_EDGE = { low: 1024, medium: 1600, high: 2048 } as const

export const DEFAULTS: TraceSettings = {
  preset: 'illustration',
  mode: 'color',
  colors: 0,
  detail: 40,
  smoothness: 60,
  corners: 'auto',
  layers: 'stacked',
  ignoreBackground: 'off',
  draw: 'fill',
  perfectShapes: true,
  gradients: false,
  quality: 'medium',
  palette: null,
  decimals: 2,
  nodeWarning: 50_000,
}

/** What each preset changes from DEFAULTS */
const PRESETS: Record<ImageKind, Partial<TraceSettings>> = {
  flat: { detail: 50, smoothness: 25, corners: 'sharp', perfectShapes: true },
  illustration: { detail: 40, smoothness: 60 },
  photo: { detail: 30, smoothness: 70, colors: 0, perfectShapes: false },
  lineart: { mode: 'bw', detail: 45, smoothness: 60, ignoreBackground: 'color' },
}

export function presetSettings(kind: ImageKind, base: TraceSettings = DEFAULTS): TraceSettings {
  return { ...base, ...PRESETS[kind], preset: kind }
}

/**
 * An agent's trace (svg_trace, svg_apply's traceImage): Automatic or a preset, then any of the
 * dialog's settings over it. Ignore background › Subject is left out: it needs the subject
 * model, which runs in the app only.
 */
export type TracePreset = 'auto' | ImageKind
export type TraceRequest = { preset: TracePreset } & Partial<
  Pick<
    TraceSettings,
    | 'mode'
    | 'colors'
    | 'detail'
    | 'smoothness'
    | 'corners'
    | 'layers'
    | 'draw'
    | 'perfectShapes'
    | 'gradients'
    | 'quality'
    | 'palette'
    | 'decimals'
  > & { ignoreBackground: 'off' | 'color' }
> & {
    /** lines in a font close to one of ours stay text: the caller's part (`withTexts`) */
    keepText?: boolean
    /** that text's main language, a Tesseract code */
    language?: string
  }
export const TRACE_PRESETS: readonly TracePreset[] = [
  'auto',
  'flat',
  'illustration',
  'photo',
  'lineart',
]

/** an agent's request as settings; `auto` gives Automatic's settings for the picture */
export function requestSettings(request: TraceRequest, auto: () => TraceSettings): TraceSettings {
  const { preset, keepText: _keepText, language: _language, ...given } = request
  return { ...(preset === 'auto' ? auto() : presetSettings(preset)), ...given }
}

/** the Quality a request opens the picture at (the long edge it is traced at) */
export const requestQuality = (request: TraceRequest) => request.quality ?? DEFAULTS.quality
