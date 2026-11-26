// SPDX-License-Identifier: Apache-2.0
/**
 * A video's synthesized sound effect as a file holds it (`AudioClip.synth`, docs/spec/video.md,
 * 1): its type, ranges and check live in `@gladoffice/music-core/sfx-synth-check`, light enough
 * for every file reader; this entry keeps them beside `./sound-clip`, which renders a clip.
 */
export {
  inSynthRange,
  SYNTH_RANGES,
  validAudioSynth,
  type AudioSynth,
  type SynthRecipe,
} from '@gladoffice/music-core/sfx-synth-check'
