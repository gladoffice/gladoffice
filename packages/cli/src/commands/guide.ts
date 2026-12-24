// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { STYLE_PROMPT_KINDS } from '@gladoffice/artboard/stylepicker/types'
import { FEATURE_3D, FEATURE_SVG } from '@gladoffice/platform/features'
import type { GuideDomain } from '../op-catalog'
import type { CommandDef } from '../registry'

/** the op guides, without a part its feature switch leaves out (as the MCP server does) */
export const GUIDE_DOMAINS: readonly GuideDomain[] = (
  [
    'slides',
    'docs',
    'sheets',
    'design',
    'text',
    'music',
    '3d',
    'svg',
    'audio',
    'subtitles',
    'image',
    'pdf',
  ] as const
).filter((d) => (FEATURE_3D || d !== '3d') && (FEATURE_SVG || d !== 'svg'))

/** `guide style --prompt --kind`: the app's prompt kinds and, outside the app, a DESIGN.md and a video */
export const STYLE_PROMPT_CHOICES = [...STYLE_PROMPT_KINDS, 'designmd', 'video'] as const

export const guideCommand: CommandDef = {
  name: 'guide',
  summary: `Print the op reference and design guides an agent needs before writing ops or specs; \`guide\` alone lists every domain with its groups. Use \`guide search "<words>"\` to find ops and topics or \`guide style <style-id>\` to read a visual style's brief or AI prompt. Topics beyond the groups: slides design|spec, design design|write-content|video-motion|fly-through-recipes|check|fonts${FEATURE_3D ? ', 3d recipe|gallery' : ''}.`,
  usage: `guide [<${[...GUIDE_DOMAINS, 'viewers', 'export'].join('|')}> [<group>|<op>|<topic>]] [--index] [--fingerprint] | guide search "<words>" | guide style <style-id> [--lang <lang>] [--prompt] [--kind <kind>]`,
  options: [
    {
      name: 'query',
      value: 'words',
      description: 'Search across domains for ops and guide topics',
    },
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
        "guide style: the user's language (default en); briefs are written in en, zh, fr, es, ja and ko, other languages get English with an answer-in-the-user's-language line",
    },
  ],
  run: (args, ctx) => import('./guide-run').then((m) => m.run(args, ctx)),
}
