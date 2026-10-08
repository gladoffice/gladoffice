// SPDX-License-Identifier: Apache-2.0
import manifest from '../../fonts/manifest.json'

/**
 * The self-hosted font families (packages/artboard/fonts, written by
 * packages/templates/tools/fonts/fetch.mjs). Only these can be picked or loaded.
 */
export interface HostedFamily {
  /** directory under fonts/ */
  slug: string
  category: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono'
  /** Google Fonts popularity rank (1 = most popular) */
  popularity: number
  /** weights that have a face (a variable family lists every named weight) */
  weights: number[]
  /** scripts covered (Google Fonts subset names) */
  subsets: string[]
  /** one whole file per weight (static CJK): megabytes on first use */
  whole?: boolean
  license: string
  licenseFile: string
  files: number
  bytes: number
}

export const HOSTED = (manifest as { families: Record<string, HostedFamily> }).families

/** One @font-face of a family (`fonts/<slug>/faces.json`). */
export interface HostedFace {
  /** weight range the file covers ([400, 400] for a static weight) */
  weight: [number, number]
  file: string
  sha256: string
  /** index into `ranges`; absent for a whole face */
  r?: number
}

export interface HostedFaces {
  ranges: string[]
  faces: HostedFace[]
}
