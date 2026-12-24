// SPDX-License-Identifier: Apache-2.0
// Speech to text for the CLI and MCP (docs/spec/stt.md, 5): the Node engine of
// `@gladoffice/stt`, loaded on use, reading the models from `GLADOFFICE_STT_DIR` or the
// checkout's `packages/stt/files/`; the media decoded as the audio command decodes it.
import { readFileSync } from 'node:fs'
import type { ResolvedTranscript } from '@gladoffice/artboard/agent/op-common'
import { noSpeechSound, transcribeRequests } from '@gladoffice/artboard/agent/video-transcribe'
import type { ArtboardDocument } from './design'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import type { SttModel, Transcriber, Transcript } from '@gladoffice/stt'
import { sttFilesDir } from '../resources'
import { CliError, EXIT } from '../result'
import { decodeAudioFile } from './audio'

const engines = new Map<string, Transcriber>()

async function engine(dir: string): Promise<Transcriber> {
  const node = await import('@gladoffice/stt/node')
  let stt = engines.get(dir)
  if (!stt) {
    stt = node.nodeTranscriber(dir)
    engines.set(dir, stt)
  }
  return stt
}

interface TranscribeFile {
  language?: string
  model?: SttModel
  traditional?: boolean
}

/** the speech in mono 16 kHz samples, or a CliError when this install has no models */
async function transcribeSamples(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: TranscribeFile,
  env: NodeJS.ProcessEnv,
): Promise<Transcript> {
  const dir = sttFilesDir(env)
  const stt = dir ? await engine(dir) : undefined
  const model = options.model ?? 'base'
  if (!stt || (await stt.availability(model)).state !== 'ready')
    throw new CliError(
      EXIT.usage,
      `speech to text is not available: the ${model} model is not installed`,
      undefined,
      {
        reason: 'unsupported',
        suggestion:
          'run `bun run assets:fetch` in a checkout, or set GLADOFFICE_STT_DIR to the speech-to-text files',
      },
    )
  const { toSpeechRate } = await import('@gladoffice/stt')
  return stt.transcribe({ audio: toSpeechRate(channels, sampleRate), ...options, model })
}

/**
 * The transcripts a video batch's transcribeCaptions ops ask for (docs/spec/stt.md, 5), of
 * the video's sound before the batch runs, made into cues before it runs.
 */
export async function readTranscripts(
  ops: readonly unknown[],
  doc: ArtboardDocument,
  env: NodeJS.ProcessEnv,
): Promise<Map<string, ResolvedTranscript>> {
  const out = new Map<string, ResolvedTranscript>()
  const requests = transcribeRequests(ops)
  if (!requests.length) return out
  const { speechPlan, speechSound } = await import('@gladoffice/artboard/export/video/speech-sound')
  const decode = async (src: string) => {
    const bytes = dataUrlBytes(src)
    // the file name only tells a browser decoder the type
    const decoded = await decodeAudioFile(
      bytes,
      `clip.${src.slice(5, src.indexOf(';')).split('/')[1] ?? 'wav'}`,
      env,
    )
    return { channels: decoded.channels, sampleRate: decoded.sampleRate }
  }
  const { transcriptCues } = await import('@gladoffice/stt')
  for (const { key, request } of requests) {
    if (out.has(key)) continue
    const { from, ...options } = request
    const plan = speechPlan(doc, from)
    const sound = plan && (await speechSound(plan, decode))
    if (!sound)
      throw new CliError(EXIT.usage, `transcribeCaptions: ${noSpeechSound(request)}`, undefined, {
        reason: 'invalid_argument',
      })
    const transcript = await transcribeSamples([sound], 16_000, options, env)
    out.set(key, {
      language: transcript.language,
      cues: transcriptCues(transcript),
      ...(plan.within ? { within: plan.within } : {}),
    })
  }
  return out
}

/** a sound or video file's speech */
export async function transcribeFile(
  file: string,
  options: TranscribeFile,
  env: NodeJS.ProcessEnv,
): Promise<Transcript> {
  const decoded = await decodeAudioFile(new Uint8Array(readFileSync(file)), file, env)
  return transcribeSamples(decoded.channels, decoded.sampleRate, options, env)
}
