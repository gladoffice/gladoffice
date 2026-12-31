// SPDX-License-Identifier: Apache-2.0
// The `.gladmusic` version (docs/spec/music/format-ops.md, File format › Versions). No imports,
// so the site build reads it as it is (apps/web/config/site-meta.ts: the pinned schema's file name).

/** The file's major version (format-ops.md, File format › Versions). */
export const FILE_SCHEMA = 2
/** The minor version this app reads in full; a file's absent `minor` is 0. */
export const FILE_MINOR = 2
/**
 * The minor version that added kept instrument sounds (`instrument.engine`, `.voice`) and
 * lyric versions (`lyrics`), the reference recording's description (`reference`) and kept
 * MusicXML elements (`extra`): the writer
 * writes it only for a song that has one of them, so other files
 * stay 2.0.
 */
export const VOICE_MINOR = 1
/**
 * The minor version that added curves of a track's volume and pan (score-model.md, Curves),
 * a part's written key (`transpose`; format-ops.md, Tracks › Written key), drum fills
 * (`global.fills`), clef changes (`Bar.clefs`; Tracks › Clef changes) and tablature (`tab`,
 * `strings`; Tracks › Tablature).
 */
export const CURVE_MINOR = 2
