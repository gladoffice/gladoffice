// SPDX-License-Identifier: Apache-2.0
// `gladoffice transcribe` (docs/spec/stt.md, 5): the speech in a sound or video file as
// subtitles with word timing, text or the transcript's JSON.
import { basename, extname } from 'node:path'
import { writeAss, writeSrt, writeVtt } from '@gladoffice/platform/subtitles'
import {
  LANGUAGES,
  STT_MODELS,
  transcriptCues,
  transcriptText,
  type SttModel,
} from '@gladoffice/stt'
import type { Transcript } from '@gladoffice/stt'
import { flagBool, flagString } from '../args'
import { transcribeFile } from '../formats/transcription'
import { resolveInput, resolveOutput, writeChecked } from '../fs'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

const WRITERS: Record<string, (t: Transcript) => string> = {
  srt: (t) => writeSrt(transcriptCues(t)),
  vtt: (t) => writeVtt(transcriptCues(t)),
  ass: (t) => writeAss(transcriptCues(t)),
  txt: transcriptText,
  json: (t) => JSON.stringify(t, null, 1) + '\n',
}

const usage = (message: string, supported: readonly string[]) =>
  new CliError(EXIT.usage, message, { supported }, { reason: 'invalid_argument' })

export const run: CommandDef['run'] = async (args, ctx) => {
  const input = resolveInput(args.positionals[0], ctx)
  const out = flagString(args, 'out')
  const format = (flagString(args, 'format') ?? (out ? extname(out).slice(1) : 'srt')).toLowerCase()
  if (!(format in WRITERS))
    throw usage('--format must be srt, vtt, ass, txt or json', Object.keys(WRITERS))
  const lang = flagString(args, 'lang')
  if (lang && lang !== 'auto' && !(LANGUAGES as readonly string[]).includes(lang))
    throw usage(`--lang: Whisper has no language "${lang}"`, ['auto', ...LANGUAGES])
  const model = flagString(args, 'model') ?? 'base'
  if (!(STT_MODELS as readonly string[]).includes(model))
    throw usage('--model must be base or small', STT_MODELS)
  const output = resolveOutput(out, ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
    fallback: input.replace(/\.[^./\\]*$/, '') + `.${format}`,
  })
  const transcript = await transcribeFile(
    input,
    {
      model: model as SttModel,
      ...(lang && lang !== 'auto' ? { language: lang } : {}),
      ...(flagBool(args, 'traditional') ? { traditional: true } : {}),
    },
    ctx.env,
  )
  await writeChecked(output, WRITERS[format]!(transcript))
  const cues = transcriptCues(transcript).length
  const words = transcript.segments.reduce((n, s) => n + s.words.length, 0)
  return {
    summary: `transcribed ${transcript.duration / 1000} s (${transcript.language}, ${words} words) → ${basename(output)}`,
    outputPath: output,
    detail: {
      language: transcript.language,
      seconds: transcript.duration / 1000,
      model,
      cues,
      words,
    },
  }
}
