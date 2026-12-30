// SPDX-License-Identifier: Apache-2.0
// A video document's captions as a subtitle file (docs/spec/video.md, 10; .ass with karaoke
// word times, docs/spec/tts.md, 5). Reading and writing SRT, WebVTT and ASS is subtitles-core's
// (`@gladoffice/subtitles-core`).
import { writeAss, writeSrt, writeVtt, type SubtitleCue } from '@gladoffice/subtitles-core'

export type SubtitleFormat = 'srt' | 'vtt' | 'ass'

/** the media types of the files */
export const SUBTITLE_TYPES: Record<SubtitleFormat, string> = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  ass: 'text/x-ssa',
}

const writeSubtitles = (cues: readonly SubtitleCue[], format: SubtitleFormat): string =>
  format === 'srt' ? writeSrt(cues) : format === 'vtt' ? writeVtt(cues) : writeAss(cues)

/**
 * the name of the .srt saved beside a video, `stem` the video's own. Beside burned-in captions
 * it must not load by itself, or the captions show twice: VLC loads any name that starts with
 * the video's and mpv the same name, with or without a language; neither one that only ends
 * with it (docs/spec/video.md, 10)
 */
export const besideVideo = (stem: string, burned: boolean): string =>
  `${burned ? 'subtitles-' : ''}${stem}.srt`

/** a document's captions as a subtitle file (cues without text left out) */
export const captionsFile = (
  doc: { captions?: { cues: readonly SubtitleCue[] } },
  format: SubtitleFormat,
): string =>
  writeSubtitles(
    (doc.captions?.cues ?? []).filter((c) => c.text.trim()),
    format,
  )
