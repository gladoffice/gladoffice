// SPDX-License-Identifier: Apache-2.0
/** General MIDI wire values: programs 0–127, channels 0–15 (9 is percussion). */
import type { InstrumentPreset } from '../model'

/**
 * `program` is written on export. On import an exact `imports` program wins, then the
 * GM family (`families`, program / 8); on channel 9 the `drums` keys. A preset with no
 * GM counterpart of its own exports the nearest program but is never chosen on import.
 */
type Mapping = {
  preset: InstrumentPreset
  program: number
  imports?: number[]
  families?: number[]
  drums?: number[]
  /** the drum key written on export when the preset has no `drums` of its own */
  drumKey?: number
}
const MAPPING: Mapping[] = [
  // the first presets, which also cover the GM families
  { preset: 'epiano', program: 4, imports: [4, 5], families: [0] },
  { preset: 'bell', program: 14, imports: [14], families: [1, 14] },
  { preset: 'organ', program: 16, imports: [16, 17, 18, 19, 20], families: [2] },
  { preset: 'pluck', program: 84, imports: [84], families: [3, 13] },
  { preset: 'bass', program: 32, imports: [32, 34, 35], families: [4] },
  { preset: 'stringPad', program: 50, imports: [49, 50, 51], families: [5, 6] },
  { preset: 'squareLead', program: 80, imports: [80, 82, 83, 85, 86, 87], families: [7, 8, 9, 10] },
  { preset: 'pad', program: 88, imports: [88, 89, 91, 92, 93, 94, 95], families: [11, 12] },
  // keys and tuned percussion
  { preset: 'piano', program: 0, imports: [0, 1, 2, 3] },
  { preset: 'harpsichord', program: 6, imports: [6, 7] },
  { preset: 'celesta', program: 8, imports: [8] },
  { preset: 'glockenspiel', program: 9, imports: [9] },
  { preset: 'musicBox', program: 10, imports: [10] },
  { preset: 'vibraphone', program: 11, imports: [11] },
  { preset: 'marimba', program: 12, imports: [12] },
  { preset: 'xylophone', program: 13, imports: [13] },
  { preset: 'accordion', program: 21, imports: [21] },
  { preset: 'harmonica', program: 22, imports: [22] },
  { preset: 'bandoneon', program: 23, imports: [23] },
  // guitars, basses and plucked strings
  { preset: 'nylonGuitar', program: 24, imports: [24] },
  { preset: 'steelGuitar', program: 25, imports: [25] },
  { preset: 'cleanGuitar', program: 27, imports: [26, 27, 28] },
  { preset: 'distortionGuitar', program: 30, imports: [29, 30, 31] },
  { preset: 'fingerBass', program: 33, imports: [33] },
  { preset: 'slapBass', program: 36, imports: [36, 37] },
  { preset: 'fmBass', program: 38, imports: [38] },
  { preset: 'sub808', program: 39, imports: [39] },
  { preset: 'harp', program: 46, imports: [46] },
  { preset: 'sitar', program: 104, imports: [104] },
  { preset: 'banjo', program: 105, imports: [105] },
  { preset: 'pipa', program: 106, imports: [106] },
  { preset: 'koto', program: 107, imports: [107] },
  { preset: 'guzheng', program: 107 },
  { preset: 'mandolin', program: 25 },
  { preset: 'ukulele', program: 24 },
  { preset: 'charango', program: 24 },
  { preset: 'oud', program: 105 },
  { preset: 'kora', program: 46 },
  // bowed strings
  { preset: 'violin', program: 40, imports: [40] },
  { preset: 'viola', program: 41, imports: [41] },
  { preset: 'cello', program: 42, imports: [42] },
  { preset: 'doubleBass', program: 43, imports: [43] },
  { preset: 'stringSection', program: 48, imports: [44, 45, 48] },
  { preset: 'timpani', program: 47, imports: [47] },
  { preset: 'fiddle', program: 110, imports: [110] },
  { preset: 'erhu', program: 110 },
  // voices, brass and winds
  { preset: 'choir', program: 52, imports: [52, 53, 54] },
  { preset: 'singer', program: 54 },
  { preset: 'singerHigh', program: 54 },
  { preset: 'trumpet', program: 56, imports: [56, 59] },
  { preset: 'trombone', program: 57, imports: [57] },
  { preset: 'tuba', program: 58, imports: [58] },
  { preset: 'frenchHorn', program: 60, imports: [60, 69] },
  { preset: 'brassSection', program: 61, imports: [61, 62, 63] },
  { preset: 'saxophone', program: 65, imports: [64, 65, 66, 67] },
  { preset: 'clarinet', program: 71, imports: [68, 70, 71] },
  { preset: 'dizi', program: 72, imports: [72] },
  { preset: 'flute', program: 73, imports: [73] },
  { preset: 'ney', program: 74, imports: [74] },
  { preset: 'quena', program: 75, imports: [75] },
  { preset: 'shakuhachi', program: 77, imports: [77] },
  { preset: 'bagpipe', program: 109, imports: [109] },
  { preset: 'sawLead', program: 81, imports: [81] },
  { preset: 'supersaw', program: 90, imports: [90] },
  { preset: 'steelpan', program: 114, imports: [114] },
  // drums: the GM percussion keys on channel 9
  { preset: 'kick', program: 0, drums: [36, 35] },
  { preset: 'snare', program: 0, drums: [38, 40] },
  { preset: 'hat', program: 0, drums: [42, 44, 46] },
  { preset: 'clap', program: 0, drums: [39] },
  { preset: 'toms', program: 0, drums: [45, 41, 43, 47, 48, 50] },
  { preset: 'crash', program: 0, drums: [49, 57, 55] },
  { preset: 'ride', program: 0, drums: [51, 53, 59] },
  { preset: 'gong', program: 0, drums: [52] },
  { preset: 'tambourine', program: 0, drums: [54] },
  { preset: 'cowbell', program: 0, drums: [56] },
  { preset: 'bongos', program: 0, drums: [60, 61] },
  { preset: 'congas', program: 0, drums: [63, 62, 64] },
  { preset: 'shaker', program: 0, drums: [70, 69, 82] },
  { preset: 'woodblock', program: 0, drums: [76, 77] },
  { preset: 'triangle', program: 0, drums: [81, 80] },
  { preset: 'kickDrum', program: 0, drumKey: 36 },
  { preset: 'snareDrum', program: 0, drumKey: 38 },
  { preset: 'hiHat', program: 0, drumKey: 42 },
  { preset: 'djembe', program: 0, drumKey: 64 },
  { preset: 'cajon', program: 0, drumKey: 36 },
  { preset: 'tabla', program: 0, drumKey: 60 },
  { preset: 'taiko', program: 0, drumKey: 41 },
]

export function programForPreset(preset: InstrumentPreset): number {
  return MAPPING.find((row) => row.preset === preset)?.program ?? 0
}

/** On percussion channel 9, `program` is the drum key instead of a program change. */
export function presetForProgram(program: number, channel: number): InstrumentPreset {
  if (channel === 9) return MAPPING.find((row) => row.drums?.includes(program))?.preset ?? 'epiano'
  return (
    MAPPING.find((row) => row.imports?.includes(program))?.preset ??
    MAPPING.find((row) => row.families?.includes(Math.floor(program / 8)))?.preset ??
    'epiano'
  )
}

/**
 * The preset that plays an unpitched instrument from its General MIDI percussion key
 * (MusicXML › Percussion): the measured acoustic kit first, then the channel 9 table.
 */
const ACOUSTIC: Record<number, InstrumentPreset> = {
  35: 'kickDrum',
  36: 'kickDrum',
  37: 'snareDrum',
  38: 'snareDrum',
  40: 'snareDrum',
  42: 'hiHat',
  44: 'hiHat',
  46: 'hiHat',
  65: 'toms',
  66: 'toms',
  75: 'woodblock',
}
export function percussionPreset(key: number | undefined): InstrumentPreset | undefined {
  if (key === undefined) return undefined
  const preset = ACOUSTIC[key] ?? presetForProgram(key, 9)
  return preset === 'epiano' ? undefined : preset
}

export function drumKeyForPreset(preset: InstrumentPreset): number | undefined {
  const row = MAPPING.find((row) => row.preset === preset)
  return row?.drums?.[0] ?? row?.drumKey
}

/** GM1 program names, in wire order; names are metadata, never musical content. */
export const GM_NAMES = [
  'Acoustic Grand Piano',
  'Bright Acoustic Piano',
  'Electric Grand Piano',
  'Honky-tonk Piano',
  'Electric Piano 1',
  'Electric Piano 2',
  'Harpsichord',
  'Clavi',
  'Celesta',
  'Glockenspiel',
  'Music Box',
  'Vibraphone',
  'Marimba',
  'Xylophone',
  'Tubular Bells',
  'Dulcimer',
  'Drawbar Organ',
  'Percussive Organ',
  'Rock Organ',
  'Church Organ',
  'Reed Organ',
  'Accordion',
  'Harmonica',
  'Tango Accordion',
  'Acoustic Guitar (nylon)',
  'Acoustic Guitar (steel)',
  'Electric Guitar (jazz)',
  'Electric Guitar (clean)',
  'Electric Guitar (muted)',
  'Overdriven Guitar',
  'Distortion Guitar',
  'Guitar Harmonics',
  'Acoustic Bass',
  'Electric Bass (finger)',
  'Electric Bass (pick)',
  'Fretless Bass',
  'Slap Bass 1',
  'Slap Bass 2',
  'Synth Bass 1',
  'Synth Bass 2',
  'Violin',
  'Viola',
  'Cello',
  'Contrabass',
  'Tremolo Strings',
  'Pizzicato Strings',
  'Orchestral Harp',
  'Timpani',
  'String Ensemble 1',
  'String Ensemble 2',
  'SynthStrings 1',
  'SynthStrings 2',
  'Choir Aahs',
  'Voice Oohs',
  'Synth Voice',
  'Orchestra Hit',
  'Trumpet',
  'Trombone',
  'Tuba',
  'Muted Trumpet',
  'French Horn',
  'Brass Section',
  'SynthBrass 1',
  'SynthBrass 2',
  'Soprano Sax',
  'Alto Sax',
  'Tenor Sax',
  'Baritone Sax',
  'Oboe',
  'English Horn',
  'Bassoon',
  'Clarinet',
  'Piccolo',
  'Flute',
  'Recorder',
  'Pan Flute',
  'Blown Bottle',
  'Shakuhachi',
  'Whistle',
  'Ocarina',
  'Lead 1 (square)',
  'Lead 2 (sawtooth)',
  'Lead 3 (calliope)',
  'Lead 4 (chiff)',
  'Lead 5 (charang)',
  'Lead 6 (voice)',
  'Lead 7 (fifths)',
  'Lead 8 (bass + lead)',
  'Pad 1 (new age)',
  'Pad 2 (warm)',
  'Pad 3 (polysynth)',
  'Pad 4 (choir)',
  'Pad 5 (bowed)',
  'Pad 6 (metallic)',
  'Pad 7 (halo)',
  'Pad 8 (sweep)',
  'FX 1 (rain)',
  'FX 2 (soundtrack)',
  'FX 3 (crystal)',
  'FX 4 (atmosphere)',
  'FX 5 (brightness)',
  'FX 6 (goblins)',
  'FX 7 (echoes)',
  'FX 8 (sci-fi)',
  'Sitar',
  'Banjo',
  'Shamisen',
  'Koto',
  'Kalimba',
  'Bag Pipe',
  'Fiddle',
  'Shanai',
  'Tinkle Bell',
  'Agogo',
  'Steel Drums',
  'Woodblock',
  'Taiko Drum',
  'Melodic Tom',
  'Synth Drum',
  'Reverse Cymbal',
  'Guitar Fret Noise',
  'Breath Noise',
  'Seashore',
  'Bird Tweet',
  'Telephone Ring',
  'Helicopter',
  'Applause',
  'Gunshot',
]
