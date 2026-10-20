// SPDX-License-Identifier: Apache-2.0
import manifest from '../hosted/manifest.json'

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
  license: string
  licenseFile: string
  files: number
  bytes: number
  /** Pinned non-Google source and local modifications, used by third-party notices. */
  source?: {
    url: string
    version: string
    files: { weight: number; file: string; sha256: string }[]
    modification: string
  }
}

export const HOSTED = (manifest as { families: Record<string, HostedFamily> }).families

/** One @font-face of a family (`hosted/<slug>/faces.json`). */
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
