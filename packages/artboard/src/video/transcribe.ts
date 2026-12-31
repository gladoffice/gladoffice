// SPDX-License-Identifier: Apache-2.0
// A video's speech as caption cues in the browser (docs/spec/stt.md, 4 and 5), for the
// Captions row's Transcribe speech… and the in-app agent's transcribeCaptions. The client,
// its worker and the models load on first use.
import type { SttProgress } from '@gladoffice/stt'
import type { ResolvedTranscript, TranscribeRequest } from '../agent/op-common'
import type { ArtboardDocument } from '../types'

/** null when the video makes no sound */
export async function transcribeVideo(
  doc: ArtboardDocument,
  { from, ...request }: TranscribeRequest,
  options: { signal?: AbortSignal; onProgress?: (progress: SttProgress) => void } = {},
): Promise<ResolvedTranscript | null> {
  const [
    { SPEECH_RATE, speechPlan, speechSound },
    { decodeAudio },
    { transcriptCues },
    { transcriber },
  ] = await Promise.all([
    import('../export/video/speech-sound'),
    import('../export/video/audio-decode'),
    import('@gladoffice/stt'),
    import('@gladoffice/stt/client'),
  ])
  const plan = speechPlan(doc, from)
  const decode = (src: string) => decodeAudio(src, { copy: false, rate: SPEECH_RATE })
  const audio = plan && (await speechSound(plan, decode, options.signal))
  if (!audio) return null
  const { language, instead, ...transcript } = await transcriber.transcribe(
    { ...request, audio },
    options,
  )
  const cues = transcriptCues({ language, ...transcript })
  return {
    language,
    cues,
    ...(plan.within ? { within: plan.within } : {}),
    ...(instead ? { smaller: true } : {}),
  }
}
