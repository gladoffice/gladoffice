// SPDX-License-Identifier: Apache-2.0
/**
 * Edit › Transcribe speech… (docs/spec/stt.md, 10): the selection's words, or the whole sound's,
 * as range labels in one undo step. Loaded on use.
 */
import { mixSteps } from '@gladoffice/audio-core'
import { inSlices } from '@gladoffice/platform/slices'
import { MAX_SOUND, toSpeechRate, transcriptCues } from '@gladoffice/stt'
import { transcriber } from '@gladoffice/stt/client'
import { openTranscribeDialog } from '@gladoffice/tts-ui/transcribe'
import { stringsFor, text, uiLang } from '@gladoffice/tts-ui/strings'
import type { AudioController } from './controller.svelte'
import { cancelled } from './controller-parts'

export async function transcribe(c: AudioController, target?: HTMLElement): Promise<void> {
  const { start, end } = c.selection
  const [from, to] = end > start ? [start, Math.min(end, c.doc.length)] : [0, c.doc.length]
  const lang = uiLang(c.lang)
  const [strings, choice] = await Promise.all([
    stringsFor(lang),
    openTranscribeDialog({
      mode: 'transcribe',
      lang: c.lang,
      signal: c.closed,
      ...(target ? { target } : {}),
    }),
  ])
  if (!choice) return
  const { chosen: _chosen, ...request } = choice
  const say = (key: Parameters<typeof text>[2]) => text(strings, lang, key)
  c.stop()
  c.message = ''
  if (((to - from) / c.rate) * 1000 > MAX_SOUND) {
    c.message = say('sttTooLong')
    return
  }
  const clips = () => c.doc.tracks.map((track) => track.clips)
  const heard = clips()
  let step: 'sttDownload' | 'transcribing' = 'transcribing'
  try {
    const transcript = await c.runTask(
      () => say(step),
      async (cancel, progress) => {
        const signal = AbortSignal.any([cancel, c.closed])
        const audio = toSpeechRate(await inSlices(mixSteps(c.doc, from, to), signal), c.rate)
        return transcriber.transcribe(
          { ...request, audio },
          {
            signal,
            onProgress: (p) => {
              step = p.stage === 'download' ? 'sttDownload' : 'transcribing'
              progress(p.stage === 'download' ? p.loaded / Math.max(p.total, 1) : p.done)
            },
          },
        )
      },
    )
    const seconds = (ms: number) => Math.min(from / c.rate + ms / 1000, to / c.rate)
    const ops = transcriptCues(transcript).map((cue) => ({
      op: 'addLabel',
      text: cue.text.replaceAll('\n', ' '),
      at: seconds(cue.start),
      to: seconds(cue.end),
    }))
    // an agent may have moved the sound meanwhile: labels in the wrong places are worse than none
    const moved = () =>
      clips().length !== heard.length || clips().some((now, i) => now !== heard[i])
    if (moved()) throw new Error('The sound changed while it was transcribed')
    if (ops.length) await c.apply(ops)
    if (!ops.length) c.message = say('noSpeech')
    else if (transcript.instead) c.message = say('smallerModel')
  } catch (error) {
    if (!cancelled(error)) c.message = say('sttFailed')
  }
}
