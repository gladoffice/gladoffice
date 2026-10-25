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
  requiredSchema,
  schema2Path,
  schema3Path,
  schema4Path,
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
  barIndexAt,
  beatAt,
  chordSpans,
  effectivePattern,
  playOrder,
  secondsAt,
  secondsFor,
  timeline,
  type ArrangedEvent,
  type Arrangement,
  type ChordSpan,
  type TempoSegment,
  type TimelineBar,
} from './arrange'
export { SAMPLE_RATE, renderScore, type RenderOptions, type StereoBuffer } from './synth/render'
export { MusicRenderer, type RenderStats } from './synth/engine'
export { encodeWav } from './wav'
export { importMusicXml, exportMusicXml } from './interchange/musicxml'
export { importMidi, exportMidi } from './interchange/midi'
export type { ImportOptions, ImportResult, InterchangeNote } from './interchange/report'
export { HARMLESS, explainHarmless, harmlessEntry } from './interchange/report'
export type { MixNote } from './interchange/import-mix'
export { programForPreset, presetForProgram } from './interchange/gm'
export {
  clickBeats,
  metronomeClicks,
  renderMetronome,
  type Click,
  type MetronomeOptions,
} from './metronome'
