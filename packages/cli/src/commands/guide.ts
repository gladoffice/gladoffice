// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { STYLE_PROMPT_KINDS } from '@gladoffice/artboard/stylepicker/types'
import type { CommandDef } from '../registry'

/** `guide style --prompt --kind`: the app's prompt kinds and, outside the app, a DESIGN.md and a video */
export const STYLE_PROMPT_CHOICES = [...STYLE_PROMPT_KINDS, 'designmd', 'video'] as const

export const guideCommand: CommandDef = {
  name: 'guide',
  summary:
    "Print the op reference and design guides an agent needs before writing ops or specs; `guide` alone lists every domain with its groups; `guide style <style-id>` prints a visual style's brief or AI prompt. Topics beyond the groups: slides design|spec, design design|video-motion|check, 3d recipe|gallery.",
  usage:
    'guide [<slides|docs|sheets|design|text|music|svg|audio|image|pdf|viewers|export> [<group>|<op>|<topic>]] [--index] [--fingerprint] | guide style <style-id> [--lang <lang>] [--prompt] [--kind <kind>]',
  options: [
    {
      name: 'prompt',
      description:
        'guide style: print the AI style prompt instead of the brief (the style only; the design craft is in `guide design design`)',
    },
    {
      name: 'kind',
      value: 'kind',
      description:
        "guide style --prompt: deck, poster, site, doc, social or card, designmd for the style as a project's DESIGN.md, or video for motion and video rules",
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
