// SPDX-License-Identifier: Apache-2.0
/**
 * Instruments resynthesized from analysed recordings (docs/spec/music.md, Realism): their
 * models are data files loaded on demand (src/synth/spectral/). Each preset's model is
 * `models/<preset>.bin`, built by tools/analyze/analyze.ts.
 */
import { spectralVoice } from '../spectral/voice'

export const SPECTRAL = {
  /**
   * Steinway grand: velocity blends the pp, mf and ff recordings and `brightness` shifts
   * that blend; `decay` stretches the decay, `release` is the damper time and `stretch`
   * keeps that much of the recorded piano's stretched tuning (0: equal temperament).
   */
  piano: spectralVoice('piano', {
    group: 'keys',
    author: 'Claude Opus 5.5',
    source: 'University of Iowa MIS, Steinway & Sons model B',
    range: [21, 108],
    params: {
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
      decay: { default: 1, min: 0.3, max: 3, step: 0.05 },
      release: { default: 0.3, min: 0.05, max: 2, step: 0.01, unit: 's' },
      stretch: { default: 0, min: 0, max: 1, step: 0.05 },
    },
  }),
}
