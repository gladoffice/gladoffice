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
    files: { weight: number; file: string; sha256: string }[]
    modification: string
  }
}

export const HOSTED = (manifest as unknown as { families: Record<string, HostedFamily> }).families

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
