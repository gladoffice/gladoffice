// SPDX-License-Identifier: Apache-2.0
import manifest from '../hosted/manifest.json' with { type: 'json' }
import { drawnWidth } from './drawn-width.mjs'
import { METRIC_FACES, metricCompatible } from './metric-compatible'

/**
 * The GladOffice fonts: the self-hosted families in packages/fonts/hosted, written by
 * packages/templates/tools/fonts/fetch.mjs (docs/spec/fonts.md, The package).
 */
export interface HostedFamily {
  /** directory under hosted/ */
  slug: string
  category: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono'
  /** Google Fonts popularity rank (1 = most popular) */
  popularity: number
  /** weights that have a face (a variable family lists every named weight) */
  weights: number[]
  /** scripts covered (Google Fonts subset names) */
  subsets: string[]
  /** Google supplies no unicode-range slices; do not preview the whole file */
  whole?: boolean
  /**
   * hosted variable axes besides `wght`, by tag: their [min, max] (`wdth` in percent);
   * docs/spec/fonts.md, Italics and variable axes
   */
  axes?: Record<string, [number, number]>
  /** italic faces are hosted (else italic text slants the upright face) */
  italic?: boolean
  /**
   * the math font for equations (an OpenType MATH table), never offered as a text font;
   * docs/spec/fonts.md, The math font
   */
  math?: boolean
  license: string
  licenseFile: string
  files: number
  bytes: number
  /** Pinned non-Google source and local modifications, used by third-party notices. */
  source?: {
    url: string
    version: string
    /** `weight` is a variable file's range */
    files: { weight: number | [number, number]; italic?: boolean; file: string; sha256: string }[]
    modification: string
  }
}

export const HOSTED = (manifest as unknown as { families: Record<string, HostedFamily> }).families

/**
 * Whether GladOffice draws `family` in its own face or one with the same widths: a hosted
 * family, a metric-compatible face, or an Office name one stands in for. Text in any other
 * family keeps its look only as outlines (svg-editor.md, Import of .ai and PDF).
 */
export function drawsAsItself(family: string): boolean {
  return (
    Object.hasOwn(HOSTED, family) ||
    METRIC_FACES.has(family.toLowerCase()) ||
    metricCompatible(family) !== undefined
  )
}

/** The width `family` draws at `stretch`, percent (docs/spec/editors.md, Font width and variable axes). */
export const hostedWidth = (family: string, stretch?: number): number =>
  drawnWidth(HOSTED[family]?.axes?.wdth, stretch)

/** The hosted math font: equations draw in it where the device has no Cambria Math. */
export const MATH_FAMILY = 'STIX Two Math'

/** One @font-face of a family (`hosted/<slug>/faces.json`). */
export interface HostedFace {
  /** weight range the file covers ([400, 400] for a static weight) */
  weight: [number, number]
  /** an italic face (else upright) */
  italic?: boolean
  /** the width range the file covers, in percent (a `wdth` axis); absent = normal only */
  stretch?: [number, number]
  file: string
  sha256: string
  /** index into `ranges`; absent for a whole face */
  r?: number
}

export interface HostedFaces {
  ranges: string[]
  faces: HostedFace[]
}
