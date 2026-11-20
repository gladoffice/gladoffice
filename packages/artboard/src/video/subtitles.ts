// SPDX-License-Identifier: Apache-2.0
// A video document's captions as a subtitle file (docs/spec/video.md, 10; .ass with karaoke
// word times, docs/spec/tts.md, 5). Reading and writing SRT, WebVTT and ASS is platform's
// (`@gladoffice/platform/subtitles`).
import { writeAss, writeSrt, writeVtt, type SubtitleCue } from '@gladoffice/platform/subtitles'

export type SubtitleFormat = 'srt' | 'vtt' | 'ass'

/** the media types of the files */
export const SUBTITLE_TYPES: Record<SubtitleFormat, string> = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  ass: 'text/x-ssa',
}

/** the cues in `format` */
const writeSubtitles = (cues: readonly SubtitleCue[], format: SubtitleFormat): string =>
  format === 'srt' ? writeSrt(cues) : format === 'vtt' ? writeVtt(cues) : writeAss(cues)

/** a document's captions as a subtitle file (cues without text left out) */
export const captionsFile = (
  doc: { captions?: { cues: readonly SubtitleCue[] } },
  format: SubtitleFormat,
): string =>
  writeSubtitles(
    (doc.captions?.cues ?? []).filter((c) => c.text.trim()),
    format,
  )
