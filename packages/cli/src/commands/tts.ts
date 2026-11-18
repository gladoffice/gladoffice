// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const ttsCommand: CommandDef = {
  name: 'tts',
  summary:
    'Speak text offline (Chinese and English) into a WAV file, with captions on request (SRT, VTT or ASS with word timing); returns the word times.',
  usage:
    'tts --text <text> --out <file.wav> [--voice id] [--speed 0.5-2] [--lang zh|en] [--captions <file.srt|vtt|ass>] [--force]',
  options: [
    { name: 'text', value: 'text', description: 'what to say' },
    { name: 'out', value: 'path', description: 'the WAV file to write (16-bit, 24 kHz mono)' },
    { name: 'voice', value: 'id', description: 'a voice id (default: the first of the language)' },
    { name: 'speed', value: 'n', description: '0.5 to 2 (default 1)' },
    { name: 'lang', value: 'zh|en', description: "the text's language (default: from the text)" },
    {
      name: 'captions',
      value: 'path',
      description: 'also write captions with word timing: .srt, .vtt or .ass',
    },
    { name: 'force', description: 'overwrite existing output files' },
  ],
  run: (args, ctx) => import('./tts-run').then((m) => m.run(args, ctx)),
}
