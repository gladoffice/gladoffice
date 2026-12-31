// SPDX-License-Identifier: Apache-2.0
import { BATCH_OPTIONS } from '../batch'
import { FINGERPRINT_OPTION } from '../fingerprint'
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'
import { FEATURE_VIDEO } from '@gladoffice/platform/features'
import { EMBED_FONTS_OPTION } from '../embed-fonts'

/** the kinds `create` makes: a video only with Video on (docs/spec/video.md, Feature switch) */
export const designKinds = (withVideo = FEATURE_VIDEO): string[] =>
  ['design', 'deck', 'site', 'app', 'video'].filter((kind) => withVideo || kind !== 'video')
export const KINDS: readonly string[] = designKinds()

export const designCommand: CommandDef = {
  name: 'design',
  summary:
    'Read, edit, check or create a GladOffice design (.glad: the Design, Website & App and Slides documents): pages, elements with ids, geometry and text; a small op set; the template validator; search and apply templates; search the picture library; write a deck, design, website or app as content by role; pack a .glad folder into a file and unpack a file into a folder (every verb takes a .glad folder where it takes a .glad file, and writes it back as a folder).',
  usage:
    'design read <file.glad> [--page n] [--masters] | design apply <file.glad> --ops <file|-> [--dry-run] [--out <path>] [--force] | design check <file.glad> [--page n] [--overlay <dir>] [--brief <text|file>] | design create (--template <id|file.json> | --blank <WxH> | --data <json|file>) [--name <name>] [--kind <kind>] [--style <style-id>] [--design-md <DESIGN.md>] --out <file.glad> [--force] | design search <query> [--category c] [--kind k] [--lang code] [--limit n] | design pictures <query> [--orientation o] [--type t] [--kind k] [--aspect r] [--limit n] [--previews] | design apply-template <file.glad> --template <id|file.json> [--sample-content | --template-page n [--page n] [--layout]] [--dry-run] [--out <path>] [--force] | design write <file.glad> --content <file|-> [--template <id|file.json>] [--embed-fonts all|<family>,…] [--dry-run] [--out <path>] [--force] | design pack <folder> <file.glad> [--force] | design unpack <file.glad> <folder>',
  options: [
    FAIL_ON_OPTION,
    {
      name: 'page',
      value: 'n',
      description:
        'read/check: only this 0-based page; apply-template with --template-page: the page it goes after or lays out',
    },
    {
      name: 'texts',
      description: 'read: instead every text, with marks for its formatting, for writeTexts',
    },
    {
      name: 'masters',
      description:
        "read: a deck's slide master (page 0) and layouts, with placeholders and slides, not its pages; edit them with the masters ops",
    },
    {
      name: 'overlay',
      value: 'dir',
      description:
        'check: write <stem>-check-p<page>.png for up to 4 pages with findings: a schematic of the page with rulers and every finding boxed and numbered',
    },
    {
      name: 'brief',
      value: 'text|file',
      description:
        "check: the user's words, or a text file of them: adds the design review's fact check (detail.facts) and detail.measures",
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    {
      name: 'dry-run',
      description:
        'apply, apply-template, write: validate and list what would change without writing',
    },
    ...BATCH_OPTIONS,
    FINGERPRINT_OPTION,
    {
      name: 'out',
      value: 'path',
      description:
        'apply/apply-template/write: write here instead of in place; create: the new .glad (required)',
    },
    { name: 'force', description: 'overwrite the --out file (pack: the .glad file)' },
    {
      ...EMBED_FONTS_OPTION,
      description: `apply-template/write: ${EMBED_FONTS_OPTION.description}`,
    },
    {
      name: 'template',
      value: 'id|file',
      description:
        'create/apply-template/write: a library template id or a template .json file; website templates carry page and element roles, section kinds and picture alt text',
    },
    {
      name: 'content',
      value: 'file',
      description:
        'write: the pages as JSON, {"topic"?, "pages": [page, …]}, or "-" for stdin. Page fields: role, brand, nav[], eyebrow, title, subtitle, date, time, location, body, bullets[], cta, ctaLink (the button’s https:, mailto: or tel: URL, or page:N), price, quote, attribution, contact, footer, notes (speaker notes), stats[] of {value, label}, items[] of {heading, body, price} (cards, roadmap steps, menu dishes), people[] of {name, title, body} (title: the job title). An unknown field is ignored with an unknown_field warning naming the one meant; a page without role gets one by the rules. Full format: `guide design write-content`',
    },
    {
      name: 'sample-content',
      description: "apply-template: take the template's pages with their sample content",
    },
    {
      name: 'template-page',
      value: 'n',
      description:
        'apply-template: only this page of the template (from 1), with its sample content, after --page (default: the last page); an empty page is replaced',
    },
    {
      name: 'layout',
      description:
        "apply-template with a template page: only that page's layout on --page, keeping the page's content",
    },
    { name: 'category', value: 'id', description: 'search: only this catalogue category' },
    {
      name: 'lang',
      value: 'code',
      description:
        "search: the query's language (en, fr, zh, zh-TW, ja…): templates named in it come first (default en)",
    },
    {
      name: 'limit',
      value: 'n',
      description: 'search/pictures: at most this many hits, 1 to 20 (default 8)',
    },
    {
      name: 'orientation',
      value: 'o',
      description: 'pictures: only landscape, portrait or square pictures',
    },
    {
      name: 'type',
      value: 't',
      description:
        'pictures: only pictures of this type (photo, illustration, painted, texture, …)',
    },
    {
      name: 'aspect',
      value: 'r',
      description: 'pictures: the frame width/height (1.5, 16:9): pictures of that shape first',
    },
    {
      name: 'previews',
      description:
        "pictures: list each hit's thumbnail (detail.previews; MCP attaches them as images)",
    },
    {
      name: 'blank',
      value: 'WxH',
      description:
        'create: an empty page of this size in px; for websites, set page and element roles, section kinds and picture alt text with design apply. Video (--kind video, default 16:9) also takes 16:9, 9:16, 1:1, 4:5, 4:3 or 21:9',
    },
    {
      name: 'data',
      value: 'json|file',
      description: 'create: a chart film {file, range?, kind?}; guide design',
    },
    { name: 'name', value: 'name', description: 'create: the document name' },
    {
      name: 'style',
      value: 'style-id',
      description:
        "create: a style id (its page name on gladoffice.com/styles, such as risograph); the result carries the style's prompt (detail.stylePrompt) to design in",
    },
    {
      name: 'design-md',
      value: 'DESIGN.md',
      description:
        "create: a project's DESIGN.md; its colours, fonts and corners (docs: heading sizes) become the new file's theme. Only its tokens are read",
    },
    {
      name: 'kind',
      value: 'kind',
      description: `create --blank/search: ${KINDS.join(', ')} (decides export and presenting; default design). For create, website is an alias for site.`,
    },
  ],
  run: (args, ctx) => import('./design-run').then((m) => m.run(args, ctx)),
}
