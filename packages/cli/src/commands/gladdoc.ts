// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'

/** `.gladdoc`, the Docs format kept in git (docs/spec/gladdoc.md, CLI and MCP). */
export const gladdocCommand: CommandDef = {
  name: 'gladdoc',
  summary:
    'Check a .gladdoc (a ZIP or its folder) after a git merge: unknown fields, a newer schema, conflict markers, duplicate ids, missing raw/ and media/ entries; each issue names its file and line, and any issue exits non-zero.',
  usage: 'gladdoc check <file.gladdoc|folder> [--fail-on error|warning|info]',
  options: [FAIL_ON_OPTION],
  run: (args, ctx) => import('./gladdoc-run').then((m) => m.run(args, ctx)),
}
