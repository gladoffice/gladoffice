// SPDX-License-Identifier: Apache-2.0
// Subtitle files in and out of a video document (docs/spec/video.md, 10): Import subtitles
// on the Captions row and an .srt or .vtt dropped on the canvas replace the captions (after
// a confirmation when there are any), as does a transcript of the video's speech; Export
// subtitles saves them through the host.
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { exportStem } from '../../utils/first-title'
import { replaceCaptions } from '../../video/ops'
import type { ResolvedTranscript } from '../../agent/op-common'
import { readSubtitles, type SubtitleCue } from '@gladoffice/platform/subtitles'
import { captionsFile, SUBTITLE_TYPES, type SubtitleFormat } from '../../video/subtitles'
import { choiceDialog, toast } from '../overlays.svelte'

/** a subtitle file by its name */
export const isSubtitleFile = (file: { name: string }): boolean => /\.(srt|vtt)$/i.test(file.name)

/**
 * Read `file` into the captions as one undo step; asks first when the video has captions.
 * False when nothing was imported.
 */
export async function importSubtitles(file: File): Promise<boolean> {
  let cues: SubtitleCue[]
  try {
    cues = readSubtitles(await file.text())
  } catch {
    cues = []
  }
  if (!cues.length) {
    toast(t('No captions found in {name}', { name: file.name }))
    return false
  }
  if (editor.doc.captions?.cues.length) {
    const ok = await choiceDialog({
      title: t('Import subtitles'),
      message: t('Replace the captions of this video with those in {name}?', { name: file.name }),
      choices: [
        { id: 'cancel', label: t('Cancel') },
        { id: 'replace', label: t('Replace'), primary: true },
      ],
    })
    if (ok !== 'replace') return false
  }
  replaceCaptions(cues)
  toast(
    t('{count, plural, one {Imported # caption} other {Imported # captions}}', {
      count: editor.doc.captions?.cues.length ?? 0,
    }),
  )
  return true
}

/**
 * A transcript of the video's speech into the captions as one undo step (docs/spec/stt.md,
 * 4); asks first when the video has captions. False when nothing was replaced.
 */
export async function applyTranscript(result: ResolvedTranscript | 'silent'): Promise<boolean> {
  if (result === 'silent' || !result.cues.length) {
    toast(t('No speech was heard in this video.'))
    return false
  }
  if (editor.doc.captions?.cues.length) {
    const ok = await choiceDialog({
      title: t('Transcribe speech'),
      message: t('Replace the captions of this video with the transcript?'),
      choices: [
        { id: 'cancel', label: t('Cancel') },
        { id: 'replace', label: t('Replace'), primary: true },
      ],
    })
    if (ok !== 'replace') return false
  }
  replaceCaptions(result.cues)
  toast(
    t('{count, plural, one {Transcribed # caption} other {Transcribed # captions}}', {
      count: editor.doc.captions?.cues.length ?? 0,
    }),
  )
  return true
}

/** the captions as a subtitle file, named after the document */
export function subtitleFile(format: SubtitleFormat): { blob: Blob; name: string } {
  return {
    blob: new Blob([captionsFile(editor.doc, format)], { type: SUBTITLE_TYPES[format] }),
    name: `${exportStem(editor.doc, editor)}.${format}`,
  }
}
