// SPDX-License-Identifier: Apache-2.0
// Generate narration from text (docs/spec/tts.md, 7; video.md, 3. Audio rows): the speech
// dialog (`@gladoffice/tts-ui`, loaded only here, on use) gives speech and word times; they
// become one Voice clip at the playhead and word-timed captions, one undo step, after a
// confirmation when captions overlap the clip.
import { t } from '../../../i18n'
import { locale } from '../../../i18n/locale.svelte'
import { editor } from '../../../store/editorStore.svelte'
import { CLIP_REFUSALS } from '../../../video/clips'
import { addNarration, overlappingCues } from '../../../video/narration'
import { wordsToCues } from '@gladoffice/platform/subtitles'
import { choiceDialog, errorToast, toast } from '../../overlays.svelte'

/** the clip's name: the text's first 40 characters, an ellipsis when cut */
function clipName(text: string): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > 40 ? `${chars.slice(0, 40).join('').trimEnd()}…` : chars.join('')
}

/**
 * Opens the speech dialog and adds its result at `at` (ms, the playhead); focus returns to
 * `target`. True when the narration was added.
 */
export async function generateNarration({
  at,
  target,
}: {
  at: number
  target?: HTMLElement
}): Promise<boolean> {
  let result
  try {
    const { openSpeechDialog } = await import('@gladoffice/tts-ui')
    result = await openSpeechDialog({
      mode: 'narration',
      lang: locale.current,
      ...(target ? { target } : {}),
    })
  } catch (error) {
    errorToast(t('Narration could not be generated.'), error)
    return false
  }
  if (!result) return false
  const { speech, text, speechLang } = result
  if (overlappingCues(editor.doc, at, Math.round(speech.duration * 1000)).length) {
    const choice = await choiceDialog({
      title: t('Generate narration'),
      message: t('Replace the captions under the narration?'),
      choices: [
        { id: 'cancel', label: t('Cancel') },
        { id: 'replace', label: t('Replace'), primary: true },
      ],
    })
    if (choice !== 'replace') return false
  }
  const made = addNarration(editor.doc, {
    speech,
    at,
    name: clipName(text),
    cues: wordsToCues(speech.words, speechLang, at),
  })
  if ('refusal' in made) {
    toast(t(CLIP_REFUSALS[made.refusal]))
    return false
  }
  return editor.replaceDocument(made.doc)
}
