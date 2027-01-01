// SPDX-License-Identifier: Apache-2.0
export * from './model'
export { clefChangeAt, hasClefs, heldClefs } from './clefs'
export * from './tab'
export { CURVE_RANGES, type CurveName } from './curves'
export type { CurvePoint } from '@gladoffice/gladformat/curve'
export { beatGroup, alignment, meterRests } from './voice-edit'
export * from './played-track'
export {
  LYRIC_LANG,
  lyricVersionFor,
  lyricVersionId,
  shownLyrics,
  type LyricVersion,
  type LyricVersions,
} from './lyric-versions'
export * from './preset-compat'
export * from './theory'
export * from './written-key'
export {
  MAX_BARS,
  MAX_FORM,
  MAX_SECTIONS,
  MAX_TRACKS,
  MusicFileError,
  isMusicPackage,
  loadVoiceCheck,
  openMusicFile,
  parseMusicFile,
  readMusicFile,
  VoiceCheckNotLoaded,
  type NewerFile,
  serialize,
  serializeReadable,
  serializeText,
  validateReferences,
} from './file'
export { readMusicText, writeMusicText } from './file-text'
export {
  byline,
  composersText,
  freeLicenseOf,
  fromSourceRecord,
  soundTags,
  withComposers,
  type SourceRecord,
} from './file-meta'
export {
  MUSIC_OP_NAMES,
  applyMusicOps,
  loadLateOps,
  audioTranscribeOp,
  chordNote,
  describeDuration,
  musicOpCatalogBody,
  scoreImportFile,
  sentAloneFailure,
  tempoDetectOp,
  nudgePitch,
  parseDuration,
  usageOf,
  type MusicOp,
  type MusicOpName,
  type MusicOpsResult,
} from './ops'
export { checkScore, type Issue, type IssueCode, type KeptChecks } from './check'
export {
  ACCOMPANIMENT_STYLES,
  accompanimentStyleOps,
  fittingStyles,
  type AccompanimentStyle,
  type AccompanimentStyleId,
} from './styles'
export {
  arrange,
  arrangeTime,
  barIndexAt,
  beatAt,
  chordSpans,
  effectivePattern,
  playOrder,
  secondsAt,
  secondsFor,
  sectionTempo,
  timeline,
  type ArrangedEvent,
  type ArrangedTime,
  type Arrangement,
  type ChordSpan,
  type TempoSegment,
  type TimelineBar,
} from './arrange'
export { renderScore, type RenderOptions, type StereoBuffer } from './synth/render'
export { SAMPLE_RATE } from './synth/sample-rate'
export { MusicRenderer, type RenderStats } from './synth/engine'
export { encodeWav } from './wav'
export {
  clipFromMusicXml,
  exportMusicXml,
  importMusicXml,
  musicXmlText,
  mxlFile,
} from './interchange/musicxml'
export { child, children, readXml, value as xmlValue, type Xml } from './interchange/musicxml-xml'
export { markSungParts, restoreInstrument, type Keyboard } from './interchange/musicxml-restore'
export { importMidi, exportMidi } from './interchange/midi'
export { importAbc, exportAbc, abcTunes, type AbcImportOptions } from './interchange/abc'
export type { ImportOptions, ImportResult, InterchangeNote } from './interchange/report'
export {
  HARMLESS,
  explainHarmless,
  groupReport,
  harmlessEntry,
  measureRanges,
} from './interchange/report'
export type { GroupedNote } from './interchange/report'
export type { MixNote } from './interchange/import-mix'
export { drumKeyForPreset, programForPreset, presetForProgram } from './interchange/gm'
export {
  CLIP_FORMAT,
  CLIP_MIME,
  CLIP_VERSION,
  MUSICXML_CLIP_MIME,
  clipScore,
  clipToMusicXml,
  copySelection,
  deleteSelectionOp,
  parseClip,
  type BarsClip,
  type ClipBar,
  type ClipSelection,
  type MusicClip,
  type NotesClip,
} from './clipboard'
export { MAX_LYRIC_TEXT, splitLyrics, type LyricStep } from './lyrics'
export {
  suggestChords,
  harmonyCandidates,
  type ChordChoice,
  type HarmonizeOptions,
  type SuggestedChord,
} from './harmonize'
export {
  clickBeats,
  clickSamples,
  metronomeClicks,
  renderMetronome,
  type Click,
  type MetronomeOptions,
} from './metronome'
export {
  DRUM_PARTS,
  NAMED_PART,
  TRACK_ROLES,
  grandStaffParts,
  trackClef,
  trackTranspose,
  type DrumPart,
  type TrackRoleName,
} from './tracks'
export { scoreText } from './score-text'
export {
  mixReference,
  monoHead,
  REFERENCE_MIXES,
  type MusicReference,
  type ReferenceAudio,
  type ReferenceMix,
} from './reference'
