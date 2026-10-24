// SPDX-License-Identifier: Apache-2.0
export * from './model'
export * from './theory'
export {
  MAX_BARS,
  MAX_FORM,
  MAX_SECTIONS,
  MusicFileError,
  gladmusicJsonSchema,
  parseMusicFile,
  serialize,
  serializeText,
  validateReferences,
} from './file'
export {
  MUSIC_OP_NAMES,
  applyMusicOps,
  describeDuration,
  musicOpCatalogBody,
  parseDuration,
  usageOf,
  type MusicOp,
  type MusicOpName,
  type MusicOpsResult,
} from './ops'
export { checkScore, type Issue, type IssueCode } from './check'
export {
  arrange,
  chordSpans,
  effectivePattern,
  timeline,
  type ArrangedEvent,
  type Arrangement,
  type ChordSpan,
  type TimelineBar,
} from './arrange'
export { SAMPLE_RATE, renderScore, type RenderOptions, type StereoBuffer } from './synth/render'
export { MusicRenderer, type RenderStats } from './synth/engine'
export { encodeWav } from './wav'
