// SPDX-License-Identifier: Apache-2.0
// `gladoffice tts` (docs/spec/tts.md, 9): text spoken offline into a WAV, captions on request.
import { basename, extname } from 'node:path'
import { writeWav } from '@gladoffice/audio-core/wav'
import {
  wordsToCues,
  writeAss,
  writeSrt,
  writeVtt,
  type SubtitleCue,
} from '@gladoffice/artboard/video/subtitles'
import type { SpeakRequest, TtsLang } from '@gladoffice/tts'
import { flagBool, flagString } from '../args'
import { speak, VOICES } from '../formats/speech'
import { resolveOutput, writeChecked } from '../fs'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

const WRITERS: Record<string, (cues: readonly SubtitleCue[]) => string> = {
  srt: writeSrt,
  vtt: writeVtt,
  ass: (cues) => writeAss(cues),
}

const usage = (message: string, extra?: Record<string, unknown>, suggestion?: string) =>
  new CliError(EXIT.usage, message, extra, {
    reason: 'invalid_argument',
    ...(suggestion ? { suggestion } : {}),
  })

export const run: CommandDef['run'] = async (args, ctx) => {
  const text = flagString(args, 'text')?.trim()
  if (!text)
    throw new CliError(EXIT.usage, 'missing --text <text>', undefined, {
      reason: 'missing_argument',
    })
  const voice = flagString(args, 'voice')
  const ids = VOICES.map((v) => v.id)
  if (voice !== undefined && !ids.includes(voice))
    throw usage(`--voice: no voice "${voice}"`, { supported: ids }, `use one of ${ids.join(', ')}`)
  const rawSpeed = flagString(args, 'speed')
  const speed = rawSpeed === undefined ? undefined : Number(rawSpeed)
  if (speed !== undefined && !(speed >= 0.5 && speed <= 2))
    throw usage('--speed must be from 0.5 to 2')
  const lang = flagString(args, 'lang')
  if (lang !== undefined && lang !== 'zh' && lang !== 'en') throw usage('--lang must be zh or en')
  const out = flagString(args, 'out')
  if (out !== undefined && extname(out).toLowerCase() !== '.wav')
    throw usage('--out must be a .wav file')
  const captions = flagString(args, 'captions')
  const format = captions ? extname(captions).slice(1).toLowerCase() : undefined
  if (captions && !(format! in WRITERS))
    throw usage('--captions must end in .srt, .vtt or .ass', { supported: Object.keys(WRITERS) })
  const force = flagBool(args, 'force')
  const output = resolveOutput(out, ctx, { force, fresh: true })
  const captionsPath = captions ? resolveOutput(captions, ctx, { force, fresh: true }) : undefined

  const request: SpeakRequest = {
    text,
    ...(voice ? { voice } : {}),
    ...(speed !== undefined ? { speed } : {}),
    ...(lang ? { lang: lang as TtsLang } : {}),
  }
  const result = await speak(request, ctx.env)
  await writeChecked(output, writeWav([result.audio], result.sampleRate, 16))
  const speechLang: TtsLang =
    (lang as TtsLang | undefined) ?? (/\p{Script=Han}/u.test(text) ? 'zh' : 'en')
  const ms = (t: number) => Math.round(t * 1000) / 1000
  const words = result.words.map((w) => ({ t0: ms(w.t0), t1: ms(w.t1), text: w.text }))
  if (captionsPath) {
    const cues = wordsToCues(result.words, speechLang)
    await writeChecked(captionsPath, WRITERS[format!]!(cues))
  }
  return {
    summary: `spoke ${ms(result.duration)} s (${words.length} words) → ${basename(output)}${captionsPath ? ` and ${basename(captionsPath)}` : ''}`,
    outputPath: output,
    detail: {
      seconds: ms(result.duration),
      sampleRate: result.sampleRate,
      voice: voice ?? VOICES.find((v) => v.lang === speechLang)?.id,
      lang: speechLang,
      words,
      ...(captionsPath ? { captions: captionsPath } : {}),
    },
  }
}
