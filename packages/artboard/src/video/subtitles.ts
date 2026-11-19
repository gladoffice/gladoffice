// SPDX-License-Identifier: Apache-2.0
// A video document's captions as a subtitle file (docs/spec/video.md, 10). Reading and
// writing SRT and WebVTT is platform's (`@gladoffice/platform/subtitles`).
import { writeSrt, writeVtt, type SubtitleCue } from '@gladoffice/platform/subtitles'

export type SubtitleFormat = 'srt' | 'vtt'

/** the media types of the two files */
export const SUBTITLE_TYPES: Record<SubtitleFormat, string> = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
}

/** a document's captions as a subtitle file (cues without text left out) */
export function captionsFile(
  doc: { captions?: { cues: readonly SubtitleCue[] } },
  format: SubtitleFormat,
): string {
  const cues = (doc.captions?.cues ?? []).filter((c) => c.text.trim())
  return format === 'srt' ? writeSrt(cues) : writeVtt(cues)
}
