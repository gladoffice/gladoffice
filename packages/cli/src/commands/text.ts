// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'

export const DEFAULT_MAX_LINES = 2000

export const textCommand: CommandDef = {
  name: 'text',
  summary:
    'Read a plain text file with line numbers, or edit it with ops: replace a line range, insert lines, replace exact text, apply a unified diff.',
  usage:
    'text read <file> [--range a-b] [--max-lines n] | text apply <file> --ops <file|-> [--dry-run] [--out <path>] [--force]',
  options: [
    { name: 'range', value: 'a-b', description: 'read: 1-based line range (default: from line 1)' },
    {
      name: 'max-lines',
      value: 'n',
      description: `read: at most this many lines (default ${DEFAULT_MAX_LINES})`,
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    ...BATCH_OPTIONS,
    { name: 'out', value: 'path', description: 'apply: write here instead of in place' },
    { name: 'force', description: 'overwrite an existing --out file' },
  ],
  run: (args, ctx) => import('./text-run').then((m) => m.run(args, ctx)),
}
