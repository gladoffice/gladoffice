// SPDX-License-Identifier: Apache-2.0
// Subtitle files in and out of a video document (docs/spec/video.md, 10): Import subtitles
// on the Captions row and an .srt or .vtt dropped on the canvas replace the captions (after
// a confirmation when there are any); Export subtitles saves them through the host.
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { safeFileName } from '../../export/gladoffice-file'
import { replaceCaptions } from '../../video/ops'
import {
  captionsFile,
  readSubtitles,
  SUBTITLE_TYPES,
  type SubtitleCue,
  type SubtitleFormat,
} from '../../video/subtitles'
import { choiceDialog, errorToast, toast } from '../overlays.svelte'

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
    errorToast(t('No captions found in {name}', { name: file.name }))
    return false
  }
  if (editor.doc.captions?.cues.length) {
    const ok = await choiceDialog({
      title: t('Import subtitles'),
      message: t('Replace the {count} captions of this video with those in {name}?', {
        count: editor.doc.captions.cues.length,
        name: file.name,
      }),
      choices: [
        { id: 'cancel', label: t('Cancel') },
        { id: 'replace', label: t('Replace'), primary: true },
      ],
    })
    if (ok !== 'replace') return false
  }
  replaceCaptions(cues)
  toast(t('Imported {count} captions', { count: editor.doc.captions?.cues.length ?? 0 }))
  return true
}

/** the captions as a subtitle file, named after the document */
export function subtitleFile(format: SubtitleFormat): { blob: Blob; name: string } {
  return {
    blob: new Blob([captionsFile(editor.doc, format)], { type: SUBTITLE_TYPES[format] }),
    name: `${safeFileName(editor.doc.name)}.${format}`,
  }
}
