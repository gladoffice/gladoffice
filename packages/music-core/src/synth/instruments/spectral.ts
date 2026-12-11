// SPDX-License-Identifier: Apache-2.0
/**
 * Instruments resynthesized from analysed recordings (docs/spec/music.md, Realism): their
 * models are data files loaded on demand (src/synth/spectral/). Each preset's model is
 * `models/<preset>.bin`, built by tools/analyze/analyze.ts.
 *
 * Piano realism acceptance (tests/instruments/spectral.test.ts):
 * - piano model data decodes and renders deterministically
 * - piano velocity morphs smoothly between recorded dynamics
 * - piano undamped treble keeps ringing after key release
 * - piano damper decay is independent of the allocated tail length
 * - piano chromatic interpolation has no discontinuities at analysed keys
 * - piano default keeps the recorded grand’s stretched tuning
 * - inaudible spectral modes fade out instead of holding their storage floor
 * The engine must preserve the bowed voices' spectra while reducing their CPU cost.
 */
import { sectionVoice, spectralVoice } from '../spectral/voice'
import type { Voice } from './voice'

/**
 * A bowed string from Iowa's arco notes: the analysed bow attack, sustain and release at
 * the note's dynamic, with a player's vibrato on top (`vibrato` cents at `vibratoRate`,
 * fading in after `vibratoDelay`; the recordings have hardly any).
 */
const bowed = (
  model: string,
  range: [number, number],
  recording: string,
  { vibrato = 12, brightness = 0.5 } = {},
): Voice =>
  spectralVoice(model, {
    group: 'bowed',
    author: 'Claude Opus 5.5 medium',
    source: `University of Iowa MIS, ${recording}`,
    pizzicato: true,
    range,
    params: {
      brightness: { default: brightness, min: 0, max: 1, step: 0.01 },
      release: { default: 0.4, min: 0.05, max: 2, step: 0.01, unit: 's' },
      vibrato: { default: vibrato, min: 0, max: 60, step: 0.5, unit: 'cents' },
      vibratoRate: { default: 5.5, min: 3, max: 8, step: 0.1, unit: 'Hz' },
      vibratoDelay: { default: 0.2, min: 0, max: 1, step: 0.01, unit: 's' },
    },
  })

export const SPECTRAL = {
  /**
   * Steinway grand: velocity blends the pp, mf and ff recordings and `brightness` shifts
   * that blend; `decay` stretches the decay, `release` is the damper time and `stretch`
   * keeps that much of the recorded piano's stretched tuning (default 1; 0: equal temperament).
   */
  piano: spectralVoice('piano', {
    group: 'keys',
    author: 'GPT 6.1 Sol xhigh',
    source: 'University of Iowa MIS, Steinway & Sons model B',
    range: [21, 108],
    undampedFrom: 89,
    ringSeconds: 4,
    params: {
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
      decay: { default: 1, min: 0.3, max: 3, step: 0.05 },
      release: { default: 0.3, min: 0.05, max: 2, step: 0.01, unit: 's' },
      stretch: { default: 1, min: 0, max: 1, step: 0.05 },
    },
  }),

  violin: bowed('violin', [55, 105], 'violin (Josue Jean-Francois, anechoic, pre-2012)'),
  viola: bowed('viola', [48, 93], 'viola (Charletta Taylor, anechoic, 1996)', { vibrato: 11 }),
  cello: bowed('cello', [36, 81], 'cello (Charles Quenoil 1923, Yoo-Jung Chang, 2012)', {
    vibrato: 10,
  }),
  // down to C1: the orchestral double bass's low C extension (classical imports, 2026-12-11)
  doubleBass: bowed('doubleBass', [24, 67], 'double bass (Wurlitzer upright, Alison Mann, 2001)', {
    vibrato: 8,
  }),
  /** The violin played as a folk fiddle: the loud bowing's brighter tone, little vibrato. */
  fiddle: bowed('violin', [55, 96], 'violin (Josue Jean-Francois, anechoic, pre-2012)', {
    vibrato: 4,
    brightness: 0.85,
  }),
  /** Six players of the double bass, cello, viola or violin model, by the note's range. */
  stringSection: sectionVoice(
    [
      { from: 0, model: 'doubleBass' },
      { from: 36, model: 'cello' },
      { from: 48, model: 'viola' },
      { from: 55, model: 'violin' },
    ],
    {
      group: 'bowed',
      author: 'Claude Opus 5.5 medium',
      source:
        'University of Iowa MIS, violin, viola, cello and double bass (as for the solo strings)',
      pizzicato: true,
      // the section's basses reach C1 with the low C extension (classical imports, 2026-12-11)
      range: [24, 103],
      params: {
        brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
        release: { default: 0.5, min: 0.05, max: 2, step: 0.01, unit: 's' },
        vibrato: { default: 10, min: 0, max: 60, step: 0.5, unit: 'cents' },
        vibratoRate: { default: 5.5, min: 3, max: 8, step: 0.1, unit: 'Hz' },
        vibratoDelay: { default: 0.2, min: 0, max: 1, step: 0.01, unit: 's' },
        players: { default: 6, min: 1, max: 12, step: 1 },
        spread: { default: 6, min: 0, max: 25, step: 0.5, unit: 'cents' },
        timing: { default: 0.025, min: 0, max: 0.1, step: 0.005, unit: 's' },
      },
    },
  ),
}
