// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'

export const audioCommand: CommandDef = {
  name: 'audio',
  summary:
    "Read, edit, check and render sound files (WAV and FLAC; MP3, M4A, Ogg and Opus decoded in a local Chrome, Chromium or Edge) with the Audio editor's ops: tracks, loudness and quiet stretches, cut, trim, fades, normalize, loudness, noise reduction, tempo, pitch, EQ, tracks and ducking; the mix as WAV, FLAC or MP3.",
  usage:
    'audio read <file.wav|flac|mp3|m4a|ogg> | audio apply <file> --ops <file|-> [--dry-run] [--quiet] [--out <path>] [--force] | audio check <file> [--target lufs] | audio render <file> --out <path> [--format wav|flac|mp3|m4a] [--bits 16|24] [--bitrate kbps] [--labels] [--force]',
  options: [
    FAIL_ON_OPTION,
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate and run the ops without writing' },
    {
      name: 'quiet',
      description:
        'apply: the op counts by name (detail.counts) instead of one record per op (detail.records)',
    },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here (.wav, .flac or .mp3) instead of in place (needed for M4A, Ogg, Opus); render: the sound file (required)',
    },
    { name: 'force', description: 'overwrite the output file' },
    {
      name: 'target',
      value: 'lufs',
      description: 'check: the loudness the mix should have (default -16 LUFS)',
    },
    {
      name: 'format',
      value: 'format',
      description:
        'render: wav, flac, mp3 or m4a (AAC-LC, 192 kbit/s) (default: the --out extension)',
    },
    {
      name: 'bits',
      value: '16|24',
      description: 'apply, render: WAV or FLAC bit depth (default: the source file’s)',
    },
    {
      name: 'bitrate',
      value: 'kbps',
      description: 'render: MP3 bitrate, an MPEG-1 rate from 32 to 320 (default 192)',
    },
    {
      name: 'labels',
      description:
        'render: one file per range label, named after --out with the label ("song 01 Intro.flac")',
    },
  ],
  run: (args, ctx) => import('./audio-run').then((m) => m.run(args, ctx)),
}
