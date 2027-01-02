// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'
import { CHART_COLOR_ALIASES } from '@gladoffice/platform/chart-colors'
import { canonicalOpName, opAliasIndex } from '@gladoffice/platform/op-catalog'
import type { CommandContext, CommandDef } from '../registry'
import { designGuideText, designOpCatalog } from '../formats/design'
import { docsCatalog } from '../formats/docx'
import { musicGuideText, musicOpCatalog } from '../formats/music'
import { sceneGuideText, sceneOpCatalog, sceneRecipeGuide } from '../formats/scene'
import { svgGuideText, svgOpCatalog } from '../formats/svg'
import { audioGuideText, audioOpCatalog } from '../formats/audio'
import { textGuideText, textOpCatalog } from '../formats/text'
import { sheetCatalog, sheetGuideText } from '../formats/xlsx-catalog'
import {
  FIELD_NOTATION,
  groupExamples,
  opLines,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type GuideDomain,
  type OpCatalog,
  type OpEntry,
} from '../op-catalog'
import { CliError, EXIT, unavailable, type CommandResult } from '../result'
import { didYouMean } from '../suggest'
import { outsideApp, SURFACES, surfaceVariant, type Surface } from '../surface'
import { templatesAvailable } from '../library-site'
import { stylepickDataDir } from '../resources'
import { GUIDE_DOMAINS, GUIDE_PAGES, STYLE_PROMPT_CHOICES, type GuidePage } from './guide'
import { createGuideSearch } from './guide-search'
import { EVERYDAY_NAMES, everydayGuide } from './everyday'
import { viewersGuide } from './viewers'
import { createBriefs } from '@gladoffice/stylepick/picker/brief'
import { FILE_OPS, isListed, withFileOps } from '../formats/pptx-file-ops'
import { closestStyles, styleIds } from '../formats/style-ids'
import { DESIGN_MD_NOTE } from '../formats/design-md'
import { DOC_INFO_OP, docInfoEntry } from '../formats/doc-info'
import { TEXTS_OP, writeTextsEntry } from '../formats/office-texts'

const TRACK_HOW =
  'make edits as tracked changes with `gladoffice docs apply <file> --ops <ops.json> --track --author "Name"` (MCP docs_apply: "track": true, "author": "Name")'

/** Review in Word: making tracked changes, then accepting them, and comments (docs/spec/docs-shared-agent.md) */
const DOCS_REVIEW_GUIDE = [
  'Make tracked changes: docs apply --track --author <name>',
  `Tracked changes and comments (Word's Review tab): ${TRACK_HOW}.`,
  'Every content edit of that batch (text, blocks, formatting) is recorded as an insertion, deletion or formatting change by that author, as Word records it with Track Changes on; without --track the edits are made directly. What cannot be recorded (headers and footers, notes, page setup) is changed directly too, and its answer says so.',
  '`docs read` lists in `holds` the footnotes, endnotes, comments and tracked changes of a block. Without --track, replaceBlocks refuses to delete them: change the words around them with findReplace, or remove them first if the user wants that.',
  '`gladoffice docs read <file> --revisions` lists the pending changes with ids; acceptChanges and rejectChanges take { "all": true }, ids, author, type, blockIndex or blockRange.',
  'Comments: addComment { blockId or blockIndex, text?, comment, author? } starts a thread; replyComment, resolveComment, editComment and deleteComment take the ids `docs read --comments` lists.',
].join('\n')

/** `guide audio sounds`: the built-in sounds `query` finds, else their categories */
const soundsGuide = async (query = '') =>
  (await import('@gladoffice/music-core/sfx-find')).findSounds(query, 40)

/** Long guides shared by topic browsing and keyword search. */
const LONG_GUIDES: Partial<
  Record<GuideDomain | GuidePage, Record<string, () => string | Promise<string>>>
> = {
  slides: {
    design: async () => (await import('@gladoffice/pipelines/slides')).SLIDES_GUIDES.design.content,
    spec: async () => (await import('@gladoffice/pipelines/slides')).SLIDES_GUIDES.spec.content,
  },
  design: {
    design: async () => (await import('@gladoffice/artboard/agent/design-guide')).DESIGN_GUIDE,
    'write-content': async () =>
      (await import('@gladoffice/artboard/agent/content')).contentGuide(),
    'video-motion': async () =>
      (await import('@gladoffice/artboard/agent/video-motion-guide')).VIDEO_MOTION_GUIDE,
    'video-recipes': async () =>
      (await import('@gladoffice/artboard/agent/video-motion-guide')).VIDEO_RECIPES_GUIDE,
    'video-explainer': async () =>
      (await import('@gladoffice/artboard/agent/video-explainer-guide')).VIDEO_EXPLAINER_GUIDE,
    'fly-through-recipes': async () =>
      (await import('@gladoffice/artboard/agent/fly-through-ops')).FLY_THROUGH_GUIDE,
    keyframes: async () =>
      (await import('@gladoffice/artboard/agent/keyframes-guide')).keyframesGuide(),
    effects: async () =>
      (await import('@gladoffice/artboard/agent/motion-catalog')).EFFECTS_TOPIC.text(),
    check: async () =>
      `${(await import('@gladoffice/artboard/agent/critic')).CRITIC_GUIDE.replace(
        /overlay: true/,
        '--overlay <dir> (MCP overlay)',
      )
        // the style check runs in the app only (it needs the style's never list)
        .replace(
          /\nstyle \(in the app\)[^\n]*/,
          '',
        )}\nFont names are checked against the design catalogue. Use \`guide design fonts\` to list locally renderable families.`,
  },
  docs: { 'track-changes': () => DOCS_REVIEW_GUIDE },
  '3d': {
    recipe: () => sceneRecipeGuide('recipe'),
    gallery: () => sceneRecipeGuide('gallery'),
  },
  audio: { sounds: () => soundsGuide() },
  pdf: { ocr: async () => (await import('../formats/pdf-ops')).PDF_OCR_GUIDE },
  viewers: { '': viewersGuide },
  everyday: { '': everydayGuide },
  export: { '': async () => (await import('./export-run')).exportGuide() },
}

const { search, guideTermMatcher } = createGuideSearch(() =>
  Promise.all([
    Promise.all(GUIDE_DOMAINS.map(loadCatalog)),
    Promise.all(
      [...GUIDE_DOMAINS, ...GUIDE_PAGES].flatMap((domain) =>
        Object.entries(LONG_GUIDES[domain] ?? {}).map(async ([topic, read]) => ({
          domain,
          topic,
          text: await read(),
        })),
      ),
    ).then(async (topics) => [
      ...topics,
      // the commands too, so "mail merge" finds `merge`, which has no ops of its own; the
      // summary stays the first line, which the match shows
      ...(await import('../cli'))
        .defaultRegistry()
        .list()
        .map((command) => ({
          domain: 'command',
          topic: command.name,
          text: [
            command.summary,
            ...(command.options ?? []).map((o) => `--${o.name} ${o.description}`),
          ].join('\n'),
          guide: `gladoffice ${command.name} --help`,
        })),
    ]),
  ]),
)
/** @public build.mjs imports it from the built lazy-commands-guide-run.mjs to make the guide lexicon */
export { guideTermMatcher }

/**
 * Every op reference is generated from the definition the executor validates against (the pptx-ops
 * markdown, the sheets zod schema, the docs op registry and tool schemas), so the guide cannot
 * drift from what `apply` accepts; `--json` returns the same catalog with each op's schema.
 */
export const run: CommandDef['run'] = async (args, ctx) => {
  const surface = flagString(args, 'surface') ?? 'cli'
  if (!(SURFACES as readonly string[]).includes(surface))
    throw new CliError(EXIT.usage, `--surface must be ${SURFACES.join(' or ')}`, undefined, {
      reason: 'invalid_argument',
    })
  const result = await guide(args, ctx)
  return {
    ...result,
    summary: outsideApp(surfaceVariant(result.summary, surface as Surface), surface as Surface),
  }
}

async function guide(args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const [domain, topic] = args.positionals
  const json = flagBool(args, 'json')
  const query = flagString(args, 'query')
  if (domain === 'audio' && topic === 'sounds') return { summary: await soundsGuide(query) }
  if (domain === 'search' || query !== undefined) {
    const result = await search(query ?? args.positionals.slice(1).join(' '))
    return json ? result : { summary: result.summary }
  }
  if (domain === 'style') return styleGuide(topic, args, ctx)
  const page = GUIDE_PAGES.find((each) => each === domain)
  if (page) return { summary: await LONG_GUIDES[page]!['']!() }
  if (flagBool(args, 'fingerprint') && (domain === undefined || isDomain(domain))) {
    return fingerprints(domain, json)
  }
  if (domain === undefined) return guideIndex(json, ctx.env)
  if (!isDomain(domain)) {
    throw new CliError(
      EXIT.usage,
      `guides available for: ${[...GUIDE_DOMAINS, ...GUIDE_PAGES].join(', ')} (export: what each file becomes and which command makes it)`,
      { usage: `gladoffice guide ${[...GUIDE_DOMAINS, ...GUIDE_PAGES].join('|')}` },
      {
        reason: 'invalid_argument',
        suggestion: 'run `gladoffice guide` for every domain with its groups',
      },
    )
  }
  if (domain === 'design' && topic === 'fonts') {
    const { designFontAvailability } = await import('../formats/design-render')
    const { report, checked } = await designFontAvailability(ctx.env)
    return {
      summary: [
        'Locally renderable families:',
        `GladOffice font files: ${report.gladoffice.join(', ') || 'none'}`,
        `Installed on this machine: ${checked ? report.machine.join(', ') || 'none found outside the local catalogue' : 'needs local Chrome, Chromium or Edge'}`,
      ].join('\n'),
      detail: { fonts: { gladoffice: report.gladoffice, machine: report.machine } },
    }
  }
  const guides = LONG_GUIDES[domain]
  if (topic && guides && Object.hasOwn(guides, topic)) return { summary: await guides[topic]!() }
  const { catalog, text } = await load(domain, topic, flagBool(args, 'index'))
  if (!topic) {
    const missingTemplates = domain === 'design' && !templatesAvailable(ctx.env)
    const capability = missingTemplates
      ? '<!-- cli -->Template catalogue unavailable in this installation. `design search` needs the template library (GLADOFFICE_LIBRARY_SITE is off). With a local template file, use `design create --template <file.json>`.<!-- /cli --><!-- mcp -->Template catalogue unavailable in this installation. `design_templates` needs the template library (GLADOFFICE_LIBRARY_SITE is off). With a local template file, use `design_create {"template":"file.json","out":"design.glad"}`.<!-- /mcp -->'
      : domain === 'design'
        ? 'Template catalogue available in this installation.'
        : ''
    return {
      summary: capability ? `${capability}\n\n${text()}` : text(),
      ...(json || missingTemplates
        ? {
            detail: {
              ...(json ? catalog : {}),
              ...(missingTemplates ? { needs: 'library:templates' } : {}),
            },
          }
        : {}),
    }
  }
  const group = catalog.groups.find((g) => g.name === topic)
  if (group) {
    const entries = catalog.ops.filter((e) => e.group === topic)
    return {
      summary: text(topic),
      ...(json
        ? { detail: { domain, fingerprint: catalog.fingerprint, group, ops: entries } }
        : {}),
    }
  }
  const op =
    domain === 'music' || domain === 'sheets'
      ? canonicalOpName(opAliasIndex(catalog.ops), topic)
      : topic
  const entry = catalog.ops.find((e) => e.op === op)
  if (!entry) {
    const names = [...catalog.groups.map((g) => g.name), ...catalog.ops.map((e) => e.op)]
    const guess = didYouMean(topic, names)
    throw new CliError(
      EXIT.usage,
      `unknown group or op: ${topic}`,
      { groups: catalog.groups.map((g) => g.name) },
      {
        reason: 'invalid_argument',
        suggestion: guess
          ? `did you mean ${guess}?`
          : `run \`gladoffice guide ${domain}\` for the groups and ops`,
      },
    )
  }
  return { summary: opText(entry), ...(json ? { detail: { ...entry } } : {}) }
}

function isDomain(value: string | undefined): value is GuideDomain {
  return (GUIDE_DOMAINS as readonly string[]).includes(value ?? '')
}

/** `guide` alone: every domain with its groups and extra topics, the notation and the length rule */
async function guideIndex(json: boolean, env: NodeJS.ProcessEnv): Promise<CommandResult> {
  // the API version and what this installation has (agent-connector.md, API version and features)
  const api = await import('../api-version')
  const features = api.features(env)
  const lines = [
    api.featuresLine(features),
    "Guides: `gladoffice guide <domain>` lists a domain's groups and ops; `gladoffice guide <domain> <group>` prints the group's fields and examples; `gladoffice guide <domain> <op>` one op.",
    'Search across guides with <!-- cli -->`gladoffice guide search "<words>"`<!-- /cli --><!-- mcp -->`guide` with `query`<!-- /mcp -->.',
    'For a compact list of signatures, run `gladoffice guide <domain> --index` or call `guide` with `index: true`. Read a group or op topic for fields and examples.',
  ]
  const groups: Record<string, string[]> = {}
  for (const d of GUIDE_DOMAINS) {
    groups[d] = (await load(d, undefined, false)).catalog.groups.map((g) => g.name)
    const extra = [...Object.keys(LONG_GUIDES[d] ?? {}), ...(d === 'design' ? ['fonts'] : [])]
    lines.push(
      `  ${d}: ${groups[d]!.join(', ')}${extra.length ? `; also ${extra.join(', ')}` : ''}`,
    )
  }
  lines.push(
    `  viewers: the read commands for e-books, email, notebooks, calendars and contacts, archives${FEATURE_BETA_FORMATS ? ', fonts, paged documents and CAD drawings' : ' and fonts'}`,
    `  everyday: ${EVERYDAY_NAMES.join(', ')}, without a file`,
    '  export: what each file becomes (pdf, png, mp4, html, …) and which command makes it',
    "  style <style-id>: a visual style's brief (--prompt: its AI prompt)",
    '',
    ...GUIDE_CONVENTIONS,
  )
  return {
    summary: lines.join('\n'),
    ...(json ? { detail: { api: api.API_VERSION, features, domains: groups } } : {}),
  }
}

/** said once, in the guide index (docs/spec/agent-editors.md, Guide completeness) */
const GUIDE_CONVENTIONS = [
  FIELD_NOTATION,
  'Lengths: docs lengths (paragraph indents and spacing, table widths and margins, page setup, pictures, text boxes) and slides positions and sizes take a number in the field\'s unit (twips, points, EMU) or a string with a unit: "12pt", "2.54cm", "0.5in", "80px". Design and SVG lengths are page px numbers.',
]

interface Loaded {
  catalog: OpCatalog
  text: (group?: string) => string
}

/** The catalog `guide <domain> --json` prints; the MCP op schemas are built from the same object. */
export async function loadCatalog(domain: GuideDomain): Promise<OpCatalog> {
  return (await load(domain, undefined, false)).catalog
}

async function load(
  domain: GuideDomain,
  topic: string | undefined,
  index: boolean,
): Promise<Loaded> {
  if (index) {
    const { catalog } = await load(domain, topic, false)
    return { catalog, text: (group) => opIndex(catalog, group) }
  }
  if (domain === 'sheets') return { catalog: sheetCatalog(), text: sheetGuideText }
  if (domain === 'design') return { catalog: designOpCatalog(), text: designGuideText }
  if (domain === 'text') return { catalog: textOpCatalog(), text: () => textGuideText() }
  if (domain === 'music') return { catalog: musicOpCatalog(), text: musicGuideText }
  if (domain === '3d') return { catalog: sceneOpCatalog(), text: sceneGuideText }
  if (domain === 'svg') return { catalog: svgOpCatalog(), text: svgGuideText }
  if (domain === 'audio') return { catalog: audioOpCatalog(), text: audioGuideText }
  if (domain === 'subtitles') {
    const { subtitleGuideText, subtitleOpCatalog } = await import('../formats/subtitles')
    return { catalog: subtitleOpCatalog(), text: subtitleGuideText }
  }
  if (domain === 'image') {
    const { imageOpCatalog, imageGuideText } = await import('../formats/image')
    return { catalog: await imageOpCatalog(), text: imageGuideText }
  }
  if (domain === 'pdf') {
    const { pdfOpCatalog, pdfGuideText } = await import('../formats/pdf-ops')
    return { catalog: pdfOpCatalog(), text: pdfGuideText }
  }
  if (domain === 'docs') {
    const { catalog, htmlRules } = await docsCatalog()
    return { catalog, text: (group) => docsGuideText(catalog, htmlRules, group) }
  }
  const docs = await import('@gladoffice/pptx-ops/op-docs')
  const catalog = slidesCatalog(docs)
  return {
    catalog,
    text: (group) => {
      if (group) return withFileOps(docs.opGuide(group)!, docs.OP_DOCS)
      return [
        'Op groups (`gladoffice guide slides <group>` prints one; `gladoffice guide slides <op>` prints one op):',
        docs.opGuideCatalog(),
        '',
        'Building a new deck: `gladoffice guide slides design` (the staged workflow: style sheet, outline, one page file at a time, build, QC) and `gladoffice guide slides spec` (the outline and page spec JSON for `gladoffice slides check` and `gladoffice create --type pptx --spec`).',
        '',
        'Every op: { "op": "<name>", "target": { "slide": <index|"s_n">, "el"?: "e_*" }, ...fields }.',
        "A project's DESIGN.md becomes the theme with importDesignMd { markdown } (no target), or `create --type pptx --design-md <file>`.",
        `The file's Info (title, author, subject, …) is set with ${DOC_INFO_OP} (no target; \`gladoffice guide slides ${DOC_INFO_OP}\`).`,
        `To translate the whole deck: read with --texts, then ${TEXTS_OP}, then \`gladoffice slides audit\` for the boxes that overflow.`,
        'Units are EMU (914400 per inch; suffixes in/cm/mm/pt/px accepted); font sizes are pt. `gladoffice slides read <file>` lists ids and geometry.',
        "Each record's `created` gives the new element's id as `gladoffice slides read` lists it, so a later batch targets it without reading again.",
        'Vocabulary:',
        catalog.groups.map((g) => `- ${g.name}: ${g.ops.join(', ')}`).join('\n'),
      ].join('\n')
    },
  }
}

type SlidesOpDocs = typeof import('@gladoffice/pptx-ops/op-docs')

/** design's words for the same slides ops (docs/spec/agent-editors.md, Op aliases) */
const SLIDES_ALIASES: Record<string, string[]> = {
  deleteElement: ['removeElement'],
  deleteSlide: ['removeSlide', 'removePage'],
}

/** design's field names for the same slides fields (agent-editors.md, Op aliases) */
const SLIDES_FIELD_ALIASES: Record<string, Record<string, string>> = {
  setTransition: { effect: 'kind' },
  addChart: { type: 'kind', ...CHART_COLOR_ALIASES },
  setChart: { 'patch.colorScheme': 'colors', 'patch.palette': 'colors' },
  addMedia: { src: 'bytes', path: 'bytes' },
}

function slidesCatalog(docs: SlidesOpDocs): OpCatalog {
  const ops: OpEntry[] = Object.entries(docs.OP_DOCS)
    .filter(([op, d]) => isListed(op, d))
    .map(([op, d]) => ({
      ...(FILE_OPS[op]
        ? { op, group: d.group, signature: FILE_OPS[op].sig, doc: FILE_OPS[op].body }
        : {
            op,
            group: d.group,
            signature: d.sig,
            doc: d.body,
            examples: d.examples,
            ...(SLIDES_ALIASES[op] ? { aliases: SLIDES_ALIASES[op] } : {}),
          }),
      ...(SLIDES_FIELD_ALIASES[op] ? { fieldAliases: SLIDES_FIELD_ALIASES[op] } : {}),
    }))
  // a DESIGN.md as the theme (docs/spec/stylepick.md 8.1): the CLI turns it into applyTheme
  const themeGroup = docs.OP_DOCS.applyTheme?.group ?? docs.OP_GROUPS[0]!
  ops.push({
    op: 'importDesignMd',
    group: themeGroup,
    signature: '{markdown}',
    doc: `${DESIGN_MD_NOTE}. It becomes an applyTheme (colours, heading and body fonts).`,
  })
  // the file's Info, written by slides apply itself (docs/spec/document-info.md, CLI and MCP)
  ops.push(docInfoEntry('deck'), writeTextsEntry('deck'))
  const groups = docs.OP_GROUPS.map((g) => ({
    name: g,
    summary: docs.OP_GUIDES[g].summary,
    ops: ops.filter((e) => e.group === g).map((e) => e.op),
  }))
  return withFingerprint({ domain: 'slides', groups, ops })
}

/** `.gladdoc`, a Word document kept in git (docs/spec/gladdoc.md, CLI and MCP). */
const GLADDOC_NOTE =
  'A document kept in git is a .gladdoc: the same document as text files a diff shows and git merges (one block per line, an id at the left). ' +
  'Make one with `gladoffice convert report.docx --to gladdoc` (a ZIP; `--out report.gladdoc/` or `--folder` for the folder a repository holds) and go back with `gladoffice convert report.gladdoc --to docx`. ' +
  'docs read, apply and check take a .gladdoc file or folder as they take a .docx; apply writes it back in its form, and unchanged blocks keep their ids. ' +
  'Merges are plain git: resolve a conflict in the .gdt lines, then run <!-- cli -->`gladdoc check report.gladdoc` (or `docs check`)<!-- /cli --><!-- mcp -->`gladoffice docs check report.gladdoc`<!-- /mcp -->.'

function docsGuideText(catalog: OpCatalog, htmlRules: string, group?: string): string {
  const lines = [
    'Word ops (`gladoffice docs apply --ops`): a JSON array; every entry has "op".',
    'Targets: { "id": "1A2B3C4D" } (or a list of ids), { "blockIndexes": [..] } or { "nodeType": "heading"|"paragraph"|"listItem"|"image"|"table", "headingLevel"? } (the editor\'s docHeading, docParagraph, docListItem are accepted too); get ids and indexes from `gladoffice docs read`. An id is the block\'s own (Word\'s paragraph id) and does not move when blocks are added or removed: prefer it to an index across reads and edits. On a table, the font and paragraph format ops reach the text of its cells; "cells": { "row", "col", "rowEnd"?, "colEnd"? } (0-based) in the target keeps them to those, as for a header row or a column of numbers. A block without an id gets one when the file is saved, so read again after an apply.',
    'Op names: camelCase; another casing (the same words joined by underscores) is read as the same op, and the answer names the op as listed here.',
    'Indexes in a batch are sequential: each op sees the document as the ops before it left it. An op that adds or removes blocks says how the later indexes moved (insertToc adds one block per heading); an insert between the lines of a table of contents (inside a field that spans blocks) is refused.',
    FIELD_NOTATION,
    "A project's DESIGN.md becomes the theme with importDesignMd { markdown } (theme colours and fonts, heading sizes), or `create --type docx --from doc.md --design-md DESIGN.md --out doc.docx`.",
    `To translate the whole document: read with --texts, then ${TEXTS_OP} (it keeps the formatting through marks).`,
    `Tracked changes: ${TRACK_HOW}; \`gladoffice guide docs track-changes\` covers accepting them and comments.`,
    'Heading numbering (1, 1.1, 1.1.1): {"op":"defineList","headings":true,"levels":[{"format":"decimal","text":"%1"},{"format":"decimal","text":"%1.%2"},{"format":"decimal","text":"%1.%2.%3"}]} numbers every Heading 1-3 through its style, as Word does; never type numbers into heading text.',
    GLADDOC_NOTE,
    '',
    ...renderGroups(catalog, group),
    ...groupExamples(catalog, group),
  ]
  if (!group || group === 'content') lines.push('', htmlRules)
  return lines.join('\n')
}

/** `--index`: every op of each group (or of one group) on one line with its signature. */
function opIndex(catalog: OpCatalog, group?: string): string {
  const lines: string[] = []
  for (const g of catalog.groups) {
    if (group && g.name !== group) continue
    lines.push(catalog.domain === 'slides' ? `## ${g.name}` : `${g.name}:`)
    for (const op of g.ops) {
      const signature = catalog.ops.find((e) => e.op === op)!.signature
      lines.push(`  ${op} ${signature.replace(/\s*\n\s*/g, ' ')}`)
    }
  }
  return lines.join('\n')
}

/**
 * One op: its typed signature, note, the field descriptions and its examples (the JSON schema
 * is in `--json`); slides ops print their reference section.
 */
function opText(entry: OpEntry): string {
  const { schema } = entry
  const lines = opLines(schema ? { ...entry, signature: signatureFromSchema(schema) } : entry)
  if (entry.doc) lines.push('', entry.doc)
  if (schema) {
    for (const [key, field] of Object.entries(schema.properties ?? {}))
      if (key !== 'op' && field.description) lines.push(`      ${key}: ${field.description}`)
  }
  if (entry.examples?.length && (schema || !entry.doc))
    lines.push('', 'Examples:', ...entry.examples.map((x) => `  ${x}`))
  return lines.join('\n')
}

async function fingerprints(
  domain: GuideDomain | undefined,
  json: boolean,
): Promise<CommandResult> {
  const out: Record<string, string> = {}
  for (const d of domain ? [domain] : GUIDE_DOMAINS)
    out[d] = (await load(d, undefined, false)).catalog.fingerprint
  return {
    summary: Object.entries(out)
      .map(([d, fp]) => `${d} ${fp}`)
      .join('\n'),
    ...(json ? { detail: { fingerprints: out } } : {}),
  }
}

/**
 * A style's brief, or with `prompt` its AI prompt (docs/spec/ai.md, Design rules), from
 * stylepick's local data; an unknown id fails naming the closest ones.
 */
export async function styleText(
  style: string,
  o: { prompt: boolean; lang: string; kind?: string | undefined },
  ctx: CommandContext,
): Promise<string> {
  const { prompt, lang: locale, kind } = o
  const label = prompt ? 'prompt' : 'brief'
  const data = ctx.env.GLADOFFICE_STYLEPICK_DATA || stylepickDataDir()
  // the package carries English only: another language reads the English bucket
  const read = async (path: string): Promise<unknown> => {
    if (!data) throw new Error('this installation has no style data')
    const english = path.replace(/\/(prompt|brief|never)\/[^/]+\//, '/$1/en/')
    const file = existsSync(join(data, path)) ? path : english
    return JSON.parse(readFileSync(join(data, file), 'utf8'))
  }
  let text: string
  try {
    if (prompt) {
      const { createPrompts } = await import('@gladoffice/stylepick/prompt')
      // a video prompt ends with the latest motion guide in its tool-neutral form, in English
      // (stylepick.md 8.1, Video)
      const motion =
        kind === 'video'
          ? {
              title: 'Video motion guide',
              text: (await import('@gladoffice/artboard/agent/video-motion-guide'))
                .VIDEO_MOTION_NEUTRAL,
            }
          : undefined
      text = await createPrompts(read)(style, {
        lang: locale,
        purpose: 'ai',
        ...(kind === undefined ? {} : { kind: kind as (typeof STYLE_PROMPT_CHOICES)[number] }),
        ...(motion ? { motion } : {}),
      })
    } else text = await createBriefs(read)(style, locale)
  } catch (err) {
    // the data is there but has no such style: name the closest ones
    const known = data ? styleIds(data) : []
    if (known.length && !known.includes(style)) {
      const close = closestStyles(style, known)
      throw new CliError(
        EXIT.usage,
        `no style "${style}" (${known.length} styles); closest: ${close.join(', ')}`,
        { closest: close },
        {
          reason: 'invalid_argument',
          suggestion: `use one of the ids in detail.closest, such as ${close[0]}`,
        },
      )
    }
    throw unavailable(
      data
        ? `no ${label} for the style ${style} (${locale}) in this installation`
        : `no ${label} for the style ${style}: this installation has no style data`,
      'library:styles',
      {
        suggestion: data
          ? 'use a style id from gladoffice.com/styles (the page name, such as risograph)'
          : 'design without a named style, or install the gladoffice package again',
      },
    )
  }
  return text
}

/**
 * `guide style <style-id>` (docs/spec/agent-editors.md, Design items and the AI): the style's
 * brief (tone of copy, layout tendency, what to avoid), for prompts.
 */
async function styleGuide(
  style: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!style)
    throw new CliError(EXIT.usage, 'guide style needs a style id', undefined, {
      reason: 'invalid_argument',
      suggestion: 'gladoffice guide style woodcut',
    })
  const locale = flagString(args, 'lang') ?? 'en'
  const prompt = flagBool(args, 'prompt')
  const kind = flagString(args, 'kind')
  if (kind !== undefined && !(STYLE_PROMPT_CHOICES as readonly string[]).includes(kind))
    throw new CliError(EXIT.usage, `kind must be one of: ${STYLE_PROMPT_CHOICES.join(', ')}`)
  const text = await styleText(style, { prompt, lang: locale, kind }, ctx)
  return {
    summary: prompt ? text : `The visual style "${style}":\n${text}`,
    ...(flagBool(args, 'json')
      ? { detail: { style, lang: locale, [prompt ? 'prompt' : 'brief']: text } }
      : {}),
  }
}
