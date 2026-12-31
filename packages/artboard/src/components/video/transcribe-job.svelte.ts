// SPDX-License-Identifier: Apache-2.0
// Transcribe speech behind the editor (docs/spec/stt.md, 4): one job at a time, with its notice
// and Cancel over the canvas while the person keeps working. Loaded with the dialog, on use.
import { mount, unmount } from 'svelte'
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
import { applyTranscript } from './captions-io'
import TranscribeNotice from './TranscribeNotice.svelte'

class Job {
  /** `changed`: the transcript waits for an answer, as the video changed under it */
  step = $state<'download' | 'transcribe' | 'changed'>('transcribe')
  percent = $state(0)
  /** the answer to `changed` */
  replace = () => {}
  constructor(readonly cancel: () => void) {}
}
export type TranscribeJob = Job

let running: HTMLElement | null = null

/** shows the job that runs, if one does: a second one joins it */
function joinTranscription(): boolean {
  running?.querySelector<HTMLElement>('[data-transcribe-cancel]')?.focus()
  return running !== null
}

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
  if (joinTranscription()) return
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
  { onBusy, closed }: Pick<EditorConfig, 'onBusy' | 'closed'>,
): Promise<void> {
  const doc = editor.documentNow
  const plan = speechPlan(doc, request.from)
  if (!plan) return applyTranscript(null)
  if (!(await mayReplace(doc, plan))) return
  const area = document.querySelector<HTMLElement>('[data-canvas-area]')
  if (closed?.aborted || !area || joinTranscription()) return
  const control = new AbortController()
  const { signal } = control
  const stop = () => control.abort()
  closed?.addEventListener('abort', stop, { once: true })
  const job = new Job(stop)
  running = document.createElement('div')
  area.append(running)
  const notice = mount(TranscribeNotice, { target: running, props: { job } })
  const ended = onBusy?.(t('Closing this tab stops the transcription.'))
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
  } finally {
    closed?.removeEventListener('abort', stop)
    void unmount(notice)
    running.remove()
    running = null
    ended?.()
  }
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
