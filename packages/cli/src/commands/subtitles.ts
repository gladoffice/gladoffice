// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import { FAIL_ON_OPTION } from '../check'
import type { CommandDef } from '../registry'

/** cues in one `subtitles read` */
export const DEFAULT_COUNT = 500

export const subtitlesCommand: CommandDef = {
  name: 'subtitles',
  summary:
    'Read, edit and check subtitle files (SRT, WebVTT, ASS, SSA, SBV, TTML, LRC): cues, shift, stretch, sync at two points, split, merge and replace; styles, notes and positions the ops do not touch stay as they are.',
  usage:
    'subtitles read <file> [--from id] [--count n] | subtitles apply <file> --ops <file|-> [--dry-run] [--out <path>] [--force] | subtitles check <file>',
  options: [
    FAIL_ON_OPTION,
    { name: 'from', value: 'id', description: 'read: the first cue to list (default: the first)' },
    {
      name: 'count',
      value: 'n',
      description: `read: at most this many cues (default ${DEFAULT_COUNT})`,
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description: 'apply: write here instead of in place; another extension writes that format',
    },
    { name: 'force', description: 'overwrite the --out file' },
  ],
  run: (args, ctx) => import('./subtitles-run').then((m) => m.run(args, ctx)),
}
