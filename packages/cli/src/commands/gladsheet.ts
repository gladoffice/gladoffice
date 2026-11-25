// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

/** `.gladsheet`, the Sheets format kept in git (docs/spec/gladsheet.md, CLI and MCP). */
export const gladsheetCommand: CommandDef = {
  name: 'gladsheet',
  summary:
    'Check a .gladsheet (a ZIP or its folder) after a git merge: conflict markers, unknown fields, a newer schema, duplicate row ids, missing styles, parts and media, and the rows and formulas a person should review because both branches moved rows or one wrote references against an older row layout; each issue names its file and line or its cells. Errors and review issues exit non-zero; --reviewed, after the named cells were checked, clears the review marks.',
  usage: 'gladsheet check <file.gladsheet|folder> [--reviewed]',
  options: [
    {
      name: 'reviewed',
      description:
        'check: the named rows and formulas were checked; rewrite the file (in its form) with the layout marks collapsed',
    },
  ],
  run: (args, ctx) => import('./gladsheet-run').then((m) => m.run(args, ctx)),
}
