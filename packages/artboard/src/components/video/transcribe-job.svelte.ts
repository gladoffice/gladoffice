// SPDX-License-Identifier: Apache-2.0
// Transcribe speech behind the editor (docs/spec/stt.md, 4). Loaded with the dialog, on use.
import type { TranscribeRequest } from '../../agent/op-common'
import { SpeechTooLong } from '@gladoffice/stt'
import {
  sameSpeech,
  speechChoices,
  speechPlan,
  type SpeechPlan,
} from '../../export/video/speech-sound'
import { locale, t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import { overlappingCues } from '../../video/narration'
import { transcribeVideo } from '../../video/transcribe'
import type { EditorConfig } from '../config'
import { choiceDialog, errorToast } from '../overlays.svelte'
import { joinJob, runJob, type Job } from './background-job.svelte'
import { applyTranscript } from './captions-io'

const captionsOf = (doc: ArtboardDocument) => JSON.stringify(doc.captions?.cues ?? [])

/** whether the captions the transcript replaces may go, asked before the minutes of work */
async function mayReplace(doc: ArtboardDocument, { within }: SpeechPlan): Promise<boolean> {
  const cues = within
    ? overlappingCues(doc, within.start, within.end - within.start)
    : (doc.captions?.cues ?? [])
  if (!cues.length) return true
  const answer = await choiceDialog({
    title: t('Transcribe speech'),
    message: within
      ? t('Replace the captions under this clip with the transcript?')
      : t('Replace the captions of this video with the transcript?'),
    choices: [
      { id: 'cancel', label: t('Cancel') },
      { id: 'replace', label: t('Replace'), primary: true },
    ],
  })
  return answer === 'replace'
}

/** Transcribe speech…: its dialog, then the work behind the editor */
export async function openTranscribe(config: EditorConfig, target: HTMLElement): Promise<void> {
  const { openTranscribeDialog } = await import('@gladoffice/tts-ui/transcribe')
  if (joinJob()) return
  const { voice, clips } = speechChoices(editor.documentNow)
  const choice = await openTranscribeDialog({
    mode: 'transcribe',
    lang: locale.current,
    target,
    sources: [
      { value: 'all', label: t('All speech') },
      ...(voice ? [{ value: 'voice', label: t('Voice') }] : []),
      ...clips.map(({ id, name }) => ({ value: id, label: name })),
    ],
  })
  if (!choice) return
  const { chosen: _, ...request } = choice
  await transcribeInBackground(request, config)
}

async function smallerModel(): Promise<string> {
  const { stringsFor, text, uiLang } = await import('@gladoffice/tts-ui/strings')
  const lang = uiLang(locale.current)
  return text(await stringsFor(lang), lang, 'smallerModel')
}

/** transcribes and replaces the captions, one undo step */
async function transcribeInBackground(
  request: TranscribeRequest,
  config: Pick<EditorConfig, 'onBusy' | 'closed'>,
): Promise<void> {
  const doc = editor.documentNow
  const plan = speechPlan(doc, request.from)
  if (!plan) return applyTranscript(null)
  if (!(await mayReplace(doc, plan))) return
  await runJob(config, t('Closing this tab stops the transcription.'), async (job, signal) => {
    try {
      const result = await transcribeVideo(doc, request, {
        signal,
        onProgress: (p) => {
          job.step = p.stage
          job.percent = Math.floor(
            100 * (p.stage === 'download' ? p.loaded / Math.max(p.total, 1) : p.done),
          )
        },
      })
      if (signal.aborted) return
      if (result?.cues.length && !(await stillFits(doc, request, job, signal))) return
      applyTranscript(result, result?.smaller && (await smallerModel()))
    } catch (error) {
      if (error instanceof SpeechTooLong)
        errorToast(t('The sound to transcribe is longer than an hour.'))
      else if (!signal.aborted) errorToast(t('The speech could not be transcribed.'), error)
    }
  })
}

/** whether the transcript may go in: the video is as it was heard, or the person says so */
async function stillFits(
  heard: ArtboardDocument,
  { from }: TranscribeRequest,
  job: Job,
  signal: AbortSignal,
): Promise<boolean> {
  const now = editor.documentNow
  if (
    captionsOf(heard) === captionsOf(now) &&
    sameSpeech(speechPlan(heard, from), speechPlan(now, from))
  )
    return true
  return new Promise((resolve) => {
    job.replace = () => resolve(true)
    signal.addEventListener('abort', () => resolve(false), { once: true })
    job.step = 'changed'
  })
}
