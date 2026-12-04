// SPDX-License-Identifier: Apache-2.0
/**
 * The original synthesizer presets as voice data (docs/spec/music.md, Instrument sounds as
 * data): graphs of engine 1's primitive nodes (docs/format/gladmusic.md, Kept instrument
 * sounds). Pure data: the preset table (model.ts) takes their parameters from here, and a
 * file that keeps its sounds holds a copy.
 */
import type { VoiceData } from './voice-data'

const p = (param: string) => ({ param })

export const CORE_VOICES = {
  pluck: {
    params: {
      harmonics: { default: 8, min: 1, max: 32, step: 1 },
      baseDecay: { default: 3, min: 0, max: 40, step: 0.1 },
      decaySlope: { default: 2.5, min: 0, max: 20, step: 0.1 },
      release: { default: 0.25, min: 0.01, max: 5, step: 0.01, unit: 's' },
    },
    pitches: 'each',
    seconds: { hold: 1, plus: p('release') },
    nodes: [
      { id: 'tone', type: 'partials', count: p('harmonics'), slope: p('decaySlope') },
      {
        id: 'out',
        type: 'envelope',
        in: 'tone',
        attack: 0.002,
        release: p('release'),
        decay: p('baseDecay'),
      },
    ],
  },
  pad: {
    params: {
      detune: { default: 7, min: 0, max: 50, step: 0.5, unit: 'cents' },
      harmonics: { default: 5, min: 1, max: 16, step: 1 },
      rolloff: { default: 1.6, min: 0.5, max: 4, step: 0.05 },
      attack: { default: 0.5, min: 0.001, max: 5, step: 0.01, unit: 's' },
      release: { default: 1, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
    pitches: 'chord',
    seconds: { hold: 1, plus: p('release') },
    nodes: [
      {
        id: 'tone',
        type: 'table',
        count: p('harmonics'),
        rolloff: p('rolloff'),
        unison: 2,
        detune: p('detune'),
      },
      { id: 'out', type: 'envelope', in: 'tone', attack: p('attack'), release: p('release') },
    ],
  },
  bass: {
    params: {
      second: { default: 0.25, min: 0, max: 1, step: 0.01 },
      decay: { default: 1.2, min: 0, max: 20, step: 0.05 },
      release: { default: 0.08, min: 0.01, max: 2, step: 0.01, unit: 's' },
    },
    pitches: 'each',
    seconds: { hold: 0.95, plus: p('release') },
    nodes: [
      { id: 'root', type: 'sine', ratio: 1 },
      { id: 'octave', type: 'sine', ratio: 2, gain: p('second'), fall: 6 },
      { id: 'both', type: 'mix', in: ['root', 'octave'] },
      {
        id: 'out',
        type: 'envelope',
        in: 'both',
        attack: 0.006,
        hold: 0.95,
        release: p('release'),
        decay: p('decay'),
      },
    ],
  },
  kick: {
    params: {
      pitch: { default: 48, min: 20, max: 200, step: 1, unit: 'Hz' },
      sweep: { default: 110, min: 0, max: 600, step: 1, unit: 'Hz' },
      sweepDecay: { default: 32, min: 1, max: 200, step: 1 },
      decay: { default: 8, min: 1, max: 60, step: 0.5 },
    },
    pitches: 'once',
    seconds: { ring: 3.6, per: p('decay') },
    nodes: [
      {
        id: 'tone',
        type: 'sweep',
        freq: p('pitch'),
        sweep: p('sweep'),
        sweepDecay: p('sweepDecay'),
      },
      { id: 'out', type: 'decay', in: 'tone', rate: p('decay') },
    ],
  },
  snare: {
    params: {
      tone: { default: 185, min: 60, max: 800, step: 1, unit: 'Hz' },
      noise: { default: 0.6, min: 0, max: 1, step: 0.01 },
      body: { default: 0.5, min: 0, max: 1, step: 0.01 },
      noiseDecay: { default: 20, min: 2, max: 120, step: 0.5 },
      toneDecay: { default: 25, min: 2, max: 120, step: 0.5 },
    },
    pitches: 'once',
    seconds: { ring: 6, per: p('noiseDecay') },
    nodes: [
      { id: 'shell', type: 'partial', freq: p('tone'), gain: p('body'), decay: p('toneDecay') },
      { id: 'hiss', type: 'noise', diff: 1, gain: 0.5 },
      { id: 'wires', type: 'decay', in: 'hiss', rate: p('noiseDecay'), gain: p('noise') },
      { id: 'out', type: 'mix', in: ['shell', 'wires'] },
    ],
  },
  hat: {
    params: {
      decay: { default: 70, min: 5, max: 300, step: 1 },
      level: { default: 0.25, min: 0, max: 1, step: 0.01 },
    },
    pitches: 'once',
    seconds: { ring: 5.6, per: p('decay') },
    nodes: [
      { id: 'hiss', type: 'noise', diff: 2 },
      { id: 'out', type: 'decay', in: 'hiss', rate: p('decay'), gain: p('level') },
    ],
  },
  squareLead: {
    params: {
      width: { default: 0.5, min: 0.05, max: 0.95, step: 0.01 },
      cutoff: { default: 4000, min: 100, max: 18000, step: 10, unit: 'Hz' },
      attack: { default: 0.01, min: 0.001, max: 2, step: 0.001, unit: 's' },
      release: { default: 0.1, min: 0.01, max: 3, step: 0.01, unit: 's' },
      vibratoDepth: { default: 8, min: 0, max: 100, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 0.1, max: 12, step: 0.1, unit: 'Hz' },
    },
    pitches: 'each',
    seconds: { hold: 1, plus: p('release') },
    nodes: [
      {
        id: 'tone',
        type: 'pulse',
        width: p('width'),
        vibratoDepth: p('vibratoDepth'),
        vibratoRate: p('vibratoRate'),
      },
      { id: 'half', type: 'gain', in: 'tone', gain: 0.5 },
      { id: 'soft', type: 'lowpass', in: 'half', cutoff: p('cutoff') },
      { id: 'out', type: 'envelope', in: 'soft', attack: p('attack'), release: p('release') },
    ],
  },
  stringPad: {
    params: {
      voices: { default: 3, min: 1, max: 7, step: 1 },
      detune: { default: 12, min: 0, max: 50, step: 0.5, unit: 'cents' },
      cutoff: { default: 3000, min: 100, max: 18000, step: 10, unit: 'Hz' },
      attack: { default: 0.6, min: 0.001, max: 5, step: 0.01, unit: 's' },
      release: { default: 1.2, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
    pitches: 'each',
    seconds: { hold: 1, plus: p('release') },
    nodes: [
      { id: 'tone', type: 'saw', unison: p('voices'), detune: p('detune') },
      { id: 'soft', type: 'lowpass', in: 'tone', cutoff: p('cutoff') },
      { id: 'half', type: 'gain', in: 'soft', gain: 0.5 },
      { id: 'out', type: 'envelope', in: 'half', attack: p('attack'), release: p('release') },
    ],
  },
} satisfies Record<string, VoiceData>
