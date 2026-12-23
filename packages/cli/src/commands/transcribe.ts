// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const transcribeCommand: CommandDef = {
  name: 'transcribe',
  summary:
    'Transcribe the speech in a sound or video file on this device (Whisper) into subtitles with word timing, text or JSON.',
  usage:
    'transcribe <media> [--out file.srt|vtt|ass|txt|json] [--format srt|vtt|ass|txt|json] [--lang auto|en|zh|…] [--model base|small] [--traditional] [--force]',
  options: [
    { name: 'out', value: 'path', description: 'the file to write (default: <media>.<format>)' },
    { name: 'format', value: 'srt|vtt|ass|txt|json', description: 'default: from --out, else srt' },
    { name: 'lang', value: 'code', description: "Whisper's language code (default: auto)" },
    { name: 'model', value: 'base|small', description: 'default base; small is slower and better' },
    { name: 'traditional', description: 'Chinese in traditional characters (default simplified)' },
    { name: 'force', description: 'overwrite an existing output file' },
  ],
  run: (args, ctx) => import('./transcribe-run').then((m) => m.run(args, ctx)),
}
