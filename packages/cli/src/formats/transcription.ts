// SPDX-License-Identifier: Apache-2.0
// Speech to text for the CLI and MCP (docs/spec/stt.md, 5): the Node engine of
// `@gladoffice/stt`, loaded on use, reading the models from `GLADOFFICE_STT_DIR` or the
// checkout's `packages/stt/files/`; the media decoded as the audio command decodes it.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { ResolvedTranscript } from '@gladoffice/artboard/agent/op-common'
import { noSpeechSound, transcribeRequests } from '@gladoffice/artboard/agent/video-transcribe'
import { isLosslessAudio, readHumAudio } from '@gladoffice/audio-core/hum-audio'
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

const tooLong = (name: string) =>
  new CliError(
    EXIT.usage,
    `${name} is longer than an hour, the most that is transcribed at once`,
    undefined,
    { reason: 'invalid_argument', suggestion: 'cut it into parts and transcribe each' },
  )

/** a sound file mono at 16 kHz; a longer WAV or FLAC throws SpeechTooLong from its header */
async function readSpeech(
  bytes: Uint8Array,
  file: string,
  env: NodeJS.ProcessEnv,
): Promise<Float32Array> {
  const { MAX_SOUND, SpeechTooLong, toSpeechRate } = await import('@gladoffice/stt')
  const name = basename(file)
  if (isLosslessAudio(bytes))
    try {
      const { samples, sampleRate } = readHumAudio(bytes, name, { maxSeconds: MAX_SOUND / 1000 })
      return toSpeechRate([samples], sampleRate)
    } catch (error) {
      if (error instanceof RangeError && error.message.includes('longer than'))
        throw new SpeechTooLong()
      // damaged, or an encoding it does not read: decodeAudioFile opens it or says why
    }
  const { channels, sampleRate } = await decodeAudioFile(bytes, file, env)
  return toSpeechRate(channels, sampleRate)
}

/** the transcript of mono 16 kHz samples, or a CliError when this install has no models */
async function transcribeSamples(
  audio: Float32Array,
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
  return stt.transcribe({ audio, ...options, model })
}

/** the refusal of one transcribeCaptions op, which a batch can go on without */
function refused(index: number, why: string): CliError {
  const message = `transcribeCaptions: ${why}`
  const failures = [{ index, op: 'transcribeCaptions', code: 'invalid_argument', message }]
  return new CliError(EXIT.usage, message, { failures }, { reason: 'invalid_argument' })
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
  const { SPEECH_RATE, speechPlan, speechSound } =
    await import('@gladoffice/artboard/export/video/speech-sound')
  const decode = async (src: string) => {
    const bytes = dataUrlBytes(src)
    // the file name only tells a browser decoder the type
    const name = `clip.${src.slice(5, src.indexOf(';')).split('/')[1] ?? 'wav'}`
    return { channels: [await readSpeech(bytes, name, env)], sampleRate: SPEECH_RATE }
  }
  const { SpeechTooLong, transcriptCues } = await import('@gladoffice/stt')
  for (const { index, key, request } of requests) {
    if (out.has(key)) continue
    const { from, ...options } = request
    const plan = speechPlan(doc, from)
    const sound =
      plan &&
      (await speechSound(plan, decode).catch((error: unknown) => {
        throw error instanceof SpeechTooLong
          ? refused(index, tooLong('the sound to transcribe').message)
          : error
      }))
    if (!sound) throw refused(index, noSpeechSound(request))
    const transcript = await transcribeSamples(sound, options, env)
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
  const bytes = new Uint8Array(readFileSync(file))
  const { fileLength } = await import('@gladoffice/artboard/media/probe')
  const { MAX_SOUND, SpeechTooLong } = await import('@gladoffice/stt')
  if (((await fileLength(new Blob([bytes]))) ?? 0) > MAX_SOUND) throw tooLong(basename(file))
  const audio = await readSpeech(bytes, file, env).catch((error: unknown) => {
    throw error instanceof SpeechTooLong ? tooLong(basename(file)) : error
  })
  return transcribeSamples(audio, options, env)
}
