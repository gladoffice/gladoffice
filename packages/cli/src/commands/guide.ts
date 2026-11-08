// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'

export const guideCommand: CommandDef = {
  name: 'guide',
  summary:
    "Print the op reference and design guides an agent needs before writing ops or specs; `guide style <style-id>` prints a visual style's brief or AI prompt.",
  usage:
    'guide <slides|docs|sheets|design|text|music> [group|op|design|spec|check] [--index] [--fingerprint] | guide style <style-id> [--lang <lang>] [--prompt] [--kind <kind>]',
  options: [
    {
      name: 'prompt',
      description:
        'guide style: print the AI style prompt instead of the brief (the style only; the design craft is in `guide design design`)',
    },
    {
      name: 'kind',
      value: 'kind',
      description: 'guide style --prompt: deck, poster, site, doc, social or card',
    },
    { name: 'index', description: 'one-line signature of every op instead of a group guide' },
    {
      name: 'surface',
      value: 'cli|mcp',
      description:
        'the reader: cli (default) names gladoffice commands, mcp the MCP tools (the MCP server sets it)',
    },
    {
      name: 'fingerprint',
      description:
        'only the catalog fingerprint (changes with any op or field); no domain = every domain',
    },
    {
      name: 'lang',
      value: 'lang',
      description:
        "guide style: the user's language (default en); stylepick writes briefs in en, zh, fr, es, ja and ko, other languages get English with an answer-in-the-user's-language line",
    },
  ],
  run: (args, ctx) => import('./guide-run').then((m) => m.run(args, ctx)),
}
