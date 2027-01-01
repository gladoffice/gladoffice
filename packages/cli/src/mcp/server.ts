// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { DESIGN_RULES, DIRECTIONS } from '@gladoffice/artboard/agent/design-rules'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { BatchCounts } from '../batch'
import { defaultRegistry, VERSION } from '../cli'
import { withWrites } from '../fs'
import type { OpFailure } from '../op-errors'
import type { CommandRegistry } from '../registry'
import type { JsonOk } from '../result'
import { DECK_TOOLS, runDeckTool } from './deck'
import { registerLiveTools } from './live'
import { loadTypedSchemas, type TypedSchemas } from './op-schemas'
import { attachOutputs, defaultOut, materializeInputs, urlErrorOutcome } from './remote'
import {
  createContext,
  disposeContext,
  imageBlocks,
  inTurn,
  runJson,
  runWithInline,
  throttled,
  type McpContext,
  type Outcome,
} from './run'
import { API_VERSION, features, installedLibraries, type Libraries } from '../api-version'
import { buildArgv, opsFileRefusal, resolveTools, toolShape, type ResolvedTool } from './tools'
import { envelopeArgumentErrors, rivalParameters, strictInput, unknownParameters } from './strict'
import { mcpEnvelope, mcpMessageTerms, mcpWording } from './wording'
import { FEATURE_3D, FEATURE_BETA_FORMATS, FEATURE_SVG } from '@gladoffice/platform/features'

// the 3D parts of the instructions, only with the 3D switch on (docs/spec/scene3d.md, Feature switch)
const ABOUT_3D = ' 3D scenes .glb,'
const WORKFLOW_3D =
  '3D scenes (.glb): model3d_read → guide("3d", "ops") → model3d_apply → model3d_check; a new scene is model3d_create. An object the user asks for (a table, a bookshelf with five shelves) is one add of a recipe node: a gallery recipe by its id with the values asked (guide("3d", "gallery")), or a recipe you write (guide("3d", "recipe")). Animation: guide("3d", "animation") (keys of the scene clip, model clips). Nothing is rendered here.'

// the SVG parts, only with the SVG switch on (docs/spec/svg-editor.md, Feature switch)
const ABOUT_SVG = ' SVG drawings .svg,'
const WORKFLOW_SVG =
  'SVG drawings and animations (.svg): svg_read → guide("svg", <group>) → svg_apply (shapes, style, arrange, path and booleans, keyframes, bones and IK); a new drawing is svg_create. The file stays an SVG any browser shows and plays; a plain SVG from another tool is imported as the SVG Vector editor imports it.'

const ABOUT = `GladOffice: create, read, convert and edit documents locally (docx, xlsx, pptx, pdf, md, html, csv, GladOffice documents and workbooks kept in git .gladdoc and .gladsheet, GladOffice designs .glad, GladOffice music .gladmusic,${ABOUT_3D}${ABOUT_SVG} sound files .wav and .flac, plain text), and reads e-books, email, notebooks, calendars and contacts, archives and fonts (guide("viewers")). Everything runs in this process; no file is sent anywhere.`
const WORKFLOW = [
  'Editing: read the file with the *_read tool; guide(<domain>) lists the ops of the *_apply tools by group; read guide(<domain>, <group>) for the fields of a group before its first op (also the gladoffice://guide/* resources); then *_apply. A rejected op names its index, reason and usage, and every rejection of a batch comes in one answer; fix them and resend, or pass mode "best-effort" to apply the valid ops and get back only the rejected ones (ops_file reads the ops from a file).',
  'Music (.gladmusic): music_read → guide("music", <group>) → music_apply → music_check → music_render (WAV, MP3 or FLAC; the score as PDF, SVG or PNG). A new song is music_create (a starter with chords and a band, the melody left to write) or music_library_search + music_library_open (a copy of a ready-made piece); music_harmonize suggests chords from a melody; convert turns MusicXML, MIDI and ABC notation into .gladmusic and back; a score from a music model the user runs locally (e.g. YuE2 writes ABC) comes in the same way. A cue for a film: music_conform turns its anchor times into bars (hits on downbeats, a rest bar with cut tails before a lock-up), music_read with timeline gives the start second of every bar, and music_render without end stops at the end of the score.',
  WORKFLOW_3D,
  WORKFLOW_SVG,
  'Sound (.wav, .flac; .mp3, .m4a, .ogg with a local Chrome): audio_read → guide("audio", <group>) → audio_apply (times in seconds) → audio_check → audio_render (WAV/FLAC/MP3/M4A).',
  'Subtitles (.srt, .vtt, .ass, .ssa, .sbv, .ttml, .lrc): subtitles_read → guide("subtitles", <group>) → subtitles_apply (times in seconds) → subtitles_check; convert turns one format into another.',
  'Before a .docx, .xlsx or .pptx is shared: inspect lists its hidden data (properties, comments, tracked changes, hidden sheets and slides, notes, picture metadata…); clean removes the categories the user picks. For PDFs, inspect lists what clean with remove "all" drops when rebuilding the drawing. Invisible text stays.',
  'A new presentation: a short deck (up to about 5 slides, or concrete content without a design brief) is one create_pptx call with ops or a spec, then slides_audit. Longer or design-sensitive decks a person will present: deck_start (style sheet + outline), deck_page once per page in order, deck_build, then slides_audit for geometry and slides_read to confirm, deck_replace to fix a page. Edits to an existing deck: slides_read + slides_apply, keeping its design.',
]

/** the in-app agent's design rules (docs/spec/ai.md, Design rules) and the style step */
const DESIGN = [
  "A new design or deck in a named style (a style id is its page name on gladoffice.com/styles, such as risograph): read style_prompt for it first (design_create takes style and returns it), write deck_start's style sheet from it, and follow it.",
  'Before a new design, page or deck, read the full design guide: guide("design", "design"); for a video also guide("design", "video-motion").',
  DIRECTIONS,
  DESIGN_RULES,
]

/** the design review after the rules (docs/spec/ai.md, Outside agents: CLI and MCP, Design review) */
const REVIEW =
  "Review what you built as the design guide's section 11 says: copy the file, render it with grid (one contact sheet of every page) and look, and run design_check (slides_audit for a .pptx) with brief, the user's words (for an edit, with the file's text from before). Write the one Review line in your answer, fix in one batch only what the review names, check once more, and keep the copy if the measures (badness) or the look got worse. If you cannot see pictures, have a model that can look at the sheet, or keep to the text checks. Two rounds at most."

/** The tools that only work with a library, by the library they need. */
const LIBRARY_TOOLS: Partial<Record<keyof Libraries, readonly string[]>> = {
  templates: ['design_templates'],
  pictures: ['design_pictures'],
  music: ['music_library_search', 'music_library_open'],
  svgAssets: ['svg_asset_search', 'svg_asset_insert'],
}

/** What this installation lacks, said once so the model does not look for it. */
function missingLibraries(libraries: Libraries): string[] {
  return [
    ...(libraries.templates
      ? []
      : [
          "This installation has no template library: there is no design_templates, and design_create, design_apply_template and design_write take a template .json file path, not a library id; design_write without a template lays the content out with the file's own design.",
        ]),
    ...(libraries.pictures
      ? []
      : ["This installation has no picture library: pictures come from the user's own files."]),
    ...(libraries.music
      ? []
      : [
          'This installation has no music library: there is no music_library_search or music_library_open; start a song with music_create. (GLADOFFICE_MUSIC_LIBRARY names the library folder, with catalog.json; the server reads it at start.)',
        ]),
  ]
}

/** the parts this server has (the build's switches; docs/spec/architecture.md, Feature switches) */
interface Parts {
  with3d: boolean
  withSvg: boolean
}

function about({ with3d, withSvg }: Parts): string {
  let text = ABOUT
  if (!with3d) text = text.replace(ABOUT_3D, '')
  if (!withSvg) text = text.replace(ABOUT_SVG, '')
  return text
}

function workflow(libraries: Libraries, { with3d, withSvg }: Parts): string[] {
  const lines = WORKFLOW.filter(
    (line) => (with3d || line !== WORKFLOW_3D) && (withSvg || line !== WORKFLOW_SVG),
  )
  return libraries.music
    ? lines
    : lines.map((line) =>
        line.replace(
          ' or music_library_search + music_library_open (a copy of a ready-made piece)',
          '',
        ),
      )
}

/** the design lines, with the picture line where there is an image library */
function design(libraries: Libraries): string[] {
  return libraries.pictures
    ? [
        ...DESIGN.slice(0, -1),
        'For a picture, use design_pictures for a real GladOffice library picture before leaving a frame empty; pass its path to slides_apply addPicture or as an image src in design_apply.',
        ...DESIGN.slice(-1),
      ]
    : DESIGN
}

/** What the client shows the model about this server before any tool is called. */
function localInstructions(libraries: Libraries, parts: Parts): string {
  return [
    about(parts),
    'Paths are absolute, or relative to the working directory the server was started in.',
    ...workflow(libraries, parts),
    ...design(libraries),
    REVIEW,
    ...missingLibraries(libraries),
  ].join('\n')
}

/** The http-mode variant: the client is on another machine, so files travel as URLs and result content. */
function remoteInstructions(baseUrl: string, libraries: Libraries, parts: Parts): string {
  const base = baseUrl.replace(/\/$/, '')
  return [
    about(parts),
    `This server runs on another machine: paths you know are not visible to it. To work on a file you have, upload it first (curl -T report.docx ${base}/files/ — the reply carries its url) and pass that url wherever a tool takes a file; any other http(s) URL the server can reach works too. Relative paths and deck folders live in a private scratch directory of this session.`,
    'Omit out: the file a tool writes comes back in the result as output_url (download it with curl -o) and, when small, as an embedded resource with the bytes.',
    ...workflow(libraries, parts),
    ...design(libraries),
    REVIEW,
    ...missingLibraries(libraries),
  ].join('\n')
}

const GUIDES: { uri: string; name: string; argv: string[]; description: string }[] = [
  {
    uri: 'gladoffice://guide/docs',
    name: 'Word ops reference',
    argv: ['guide', 'docs'],
    description: 'every docs_apply op with its fields and the restricted-HTML rules',
  },
  {
    uri: 'gladoffice://guide/sheets',
    name: 'Excel ops reference',
    argv: ['guide', 'sheets'],
    description: 'every sheet_apply DSL op with its fields',
  },
  {
    uri: 'gladoffice://guide/slides',
    name: 'PowerPoint ops reference',
    argv: ['guide', 'slides'],
    description: 'the slides_apply op groups and vocabulary',
  },
  {
    uri: 'gladoffice://guide/design',
    name: 'Design ops reference',
    argv: ['guide', 'design'],
    description: 'every design_apply op for .glad designs with its fields',
  },
  {
    uri: 'gladoffice://guide/text',
    name: 'Text ops reference',
    argv: ['guide', 'text'],
    description: 'the text_apply ops: line ranges, exact text, unified diffs',
  },
  {
    uri: 'gladoffice://guide/music',
    name: 'Music ops reference',
    argv: ['guide', 'music'],
    description: 'every music_apply op for .gladmusic scores with its fields',
  },
  {
    uri: 'gladoffice://guide/3d',
    name: '3D scene ops reference',
    argv: ['guide', '3d', 'ops'],
    description: 'every model3d_apply operation for .glb scenes with its usage and fields',
  },
  {
    uri: 'gladoffice://guide/svg',
    name: 'SVG ops reference',
    argv: ['guide', 'svg'],
    description: 'every svg_apply op for .svg drawings with its fields, by group',
  },
  {
    uri: 'gladoffice://guide/audio',
    name: 'Audio ops reference',
    argv: ['guide', 'audio'],
    description: 'every audio_apply op for sound files with its fields',
  },
  {
    uri: 'gladoffice://guide/subtitles',
    name: 'Subtitle ops reference',
    argv: ['guide', 'subtitles'],
    description: 'every subtitles_apply op for subtitle files with its fields',
  },
  {
    uri: 'gladoffice://guide/image',
    name: 'Image ops reference',
    argv: ['guide', 'image'],
    description: 'every image_apply op for images with its fields',
  },
  {
    uri: 'gladoffice://guide/pdf',
    name: 'PDF ops reference',
    argv: ['guide', 'pdf'],
    description: 'every pdf_apply op for PDF forms and pages with its fields',
  },
  {
    uri: 'gladoffice://guide/export',
    name: 'Export routes',
    argv: ['guide', 'export'],
    description: 'what each file becomes and the tool that makes it; the batch categories',
  },
  {
    uri: 'gladoffice://guide/slides/design',
    name: 'Deck design guide',
    argv: ['guide', 'slides', 'design'],
    description: 'the staged deck workflow: style sheet, outline, one page at a time, build, QC',
  },
  {
    uri: 'gladoffice://guide/design/design',
    name: 'Design guide',
    argv: ['guide', 'design', 'design'],
    description:
      'the full design guide for a new design, page or deck: brief, colour, type, composition, pictures, copy, review',
  },
  {
    uri: 'gladoffice://guide/design/video-motion',
    name: 'Video motion guide',
    argv: ['guide', 'design', 'video-motion'],
    description:
      'motion for a video: treatment, story, hero form, shot and anchor table, frame checks, sound, easing, cuts with a cause, photos, footage (recipes: video-recipes)',
  },
  {
    uri: 'gladoffice://guide/design/video-recipes',
    name: 'Video recipes',
    argv: ['guide', 'design', 'video-recipes'],
    description:
      'video recipes with numbers: caused cuts, a software demo with cursorPath, a card flip, a chart hover tour, a score of its own, light fields',
  },
  {
    uri: 'gladoffice://guide/design/fly-through-recipes',
    name: 'Fly-through recipes',
    argv: ['guide', 'design', 'fly-through-recipes'],
    description:
      'the fly-through behind a deck or website page: a platformer, a 3D model or a depth road, one recipe per kind',
  },
  {
    uri: 'gladoffice://guide/design/keyframes',
    name: 'Keyframes reference',
    argv: ['guide', 'design', 'keyframes'],
    description:
      'every field, easing and param of the keyframes effect (params.kf), what shows before a step and what at counts from',
  },
  {
    uri: 'gladoffice://guide/design/effects',
    name: 'Animation catalogue',
    argv: ['guide', 'design', 'effects'],
    description:
      'every animation effect, trigger, page transition and camera move the Animate panel offers, by group, with the documents and parameters each takes',
  },
  {
    uri: 'gladoffice://guide/design/video-explainer',
    name: 'Video explainer recipe',
    argv: ['guide', 'design', 'video-explainer'],
    description:
      'explainer and diagram videos: one point, one example, positions from formulas, labels on the spoken word, a single-shot explainer',
  },
  {
    uri: 'gladoffice://guide/slides/spec',
    name: 'Deck spec format',
    argv: ['guide', 'slides', 'spec'],
    description: 'the outline and one-page spec JSON the deck_* tools take',
  },
  {
    uri: 'gladoffice://guide/everyday',
    name: 'Everyday sums and dates',
    argv: ['guide', 'everyday'],
    description: 'the functions of the everyday tool with their fields and examples',
  },
  {
    uri: 'gladoffice://guide/viewers',
    name: 'Viewer tools',
    argv: ['guide', 'viewers'],
    description:
      'the read tools for e-books, email, notebooks, calendars and contacts, archives and fonts',
  },
]

interface ServerOptions {
  /** the 3D switch (default: the build's; docs/spec/scene3d.md, Feature switch) */
  with3d?: boolean
  /** the SVG switch (default: the build's; docs/spec/svg-editor.md, Feature switch) */
  withSvg?: boolean
  /** the Beta formats switch (default: the build's; docs/spec/architecture.md, Feature switches) */
  withBetaFormats?: boolean
  registry?: CommandRegistry
  /** which libraries are installed (default: looked up on disk) */
  libraries?: Partial<Libraries>
}

let typedSchemas: Promise<TypedSchemas> | undefined

export async function createMcpServer(
  ctx: McpContext,
  opts: ServerOptions = {},
): Promise<McpServer> {
  const with3d = opts.with3d ?? FEATURE_3D
  const withSvg = opts.withSvg ?? FEATURE_SVG
  const parts = { with3d, withSvg }
  const withBeta = opts.withBetaFormats ?? FEATURE_BETA_FORMATS
  const registry = opts.registry ?? defaultRegistry(with3d, withSvg, withBeta)
  const remote = ctx.mode === 'http'
  const typed = await (typedSchemas ??= loadTypedSchemas())
  const libraries = { ...installedLibraries(ctx.env), ...opts.libraries }
  const server = new McpServer(
    { name: 'gladoffice', version: VERSION },
    {
      instructions: remote
        ? remoteInstructions(ctx.baseUrl ?? '', libraries, parts)
        : localInstructions(libraries, parts),
      // the API version and what this installation has (agent-connector.md, API version and features)
      capabilities: {
        experimental: {
          gladoffice: {
            api: API_VERSION,
            features: { ...features(ctx.env, { with3d, withSvg, libraries }) },
          },
        },
      },
    },
  )
  envelopeArgumentErrors(server)

  const absent = new Set(
    (Object.keys(LIBRARY_TOOLS) as (keyof Libraries)[]).flatMap((library) =>
      libraries[library] ? [] : (LIBRARY_TOOLS[library] ?? []),
    ),
  )
  const tools = resolveTools(registry, with3d, withSvg, withBeta).filter(
    (tool) => !absent.has(tool.name),
  )
  for (const tool of tools) {
    const shape = toolShape(tool, ctx.mode, typed)
    // there is no GladOffice window in front of a remote client
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: strictInput(shape),
        annotations: {
          readOnlyHint: tool.readOnly === true,
          openWorldHint: false,
        },
      },
      async (args, extra) => {
        const refused =
          unknownParameters(tool.name, args, Object.keys(shape)) ??
          rivalParameters(tool, args) ??
          opsFileRefusal(tool, args)
        if (refused) return toResult({ error: refused }, { name: tool.name, ctx, tools })
        const written = new Set<string>()
        const token = extra._meta?.progressToken
        const call: McpContext = {
          ...ctx,
          signal: extra.signal,
          ...(token === undefined
            ? {}
            : {
                progress: throttled(
                  (unit, done, total) =>
                    void extra
                      .sendNotification({
                        method: 'notifications/progress',
                        params: {
                          progressToken: token,
                          progress: done,
                          total,
                          message: `${unit} ${done}/${total}`,
                        },
                      })
                      .catch(() => undefined),
                ),
              }),
        }
        const outcome = await withWrites(() => {
          const run = () => runTool(tool, { ...(args as Record<string, unknown>) }, call)
          const target = editedFile(tool, args as Record<string, unknown>)
          return target === undefined ? run() : inTurn(target, call, run)
        }, written)
        return toResult(outcome, {
          written,
          name: tool.name,
          images: tool.images,
          plainText: tool.plainText,
          ctx,
          tools,
          params: tool.params,
        })
      },
    )
  }

  for (const tool of DECK_TOOLS) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: strictInput(tool.shape),
        annotations: { readOnlyHint: tool.readOnly === true, openWorldHint: false },
      },
      async (args, { signal }) => {
        const unknown = unknownParameters(tool.name, args, Object.keys(tool.shape))
        if (unknown) return toResult({ error: unknown }, { name: tool.name, ctx, tools })
        const written = new Set<string>()
        const outcome = await withWrites(
          () => runDeckTool(tool, args as Record<string, unknown>, { ...ctx, signal }),
          written,
        )
        return toResult(outcome, {
          written,
          name: tool.name,
          params: Object.keys(tool.shape).map((key) => ({
            key,
            option: key === 'index' ? 'slide' : key,
          })),
          ctx,
          tools,
        })
      },
    )
  }

  // the live app is on this computer: not for a remote client
  if (!remote) registerLiveTools(server, { cwd: ctx.cwd, env: ctx.env })

  for (const g of GUIDES.filter(
    (g) => (with3d || g.argv[1] !== '3d') && (withSvg || g.argv[1] !== 'svg'),
  )) {
    server.registerResource(
      g.name,
      g.uri,
      { description: g.description, mimeType: 'text/plain' },
      async (uri) => {
        const r = await runJson([...g.argv, '--surface', 'mcp'], ctx)
        const text = mcpWording(r.ok ? r.ok.summary : `${r.error.message}`, tools)
        return { contents: [{ uri: uri.href, mimeType: 'text/plain', text }] }
      },
    )
  }
  return server
}

/** The one file a call writes: `out`, else the file it edits in place. */
function editedFile(tool: ResolvedTool, args: Record<string, unknown>): string | undefined {
  // without `out` these write a new file beside their input
  const besides = tool.command === 'convert' || tool.command === 'export'
  const target = tool.readOnly ? undefined : (args.out ?? (besides ? undefined : args.file))
  return typeof target === 'string' && target ? target : undefined
}

async function runTool(
  tool: ResolvedTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): Promise<Outcome> {
  if (ctx.mode === 'http') {
    try {
      await materializeInputs(tool, args, ctx)
    } catch (err) {
      return urlErrorOutcome(tool, err)
    }
    defaultOut(tool, args, ctx)
  }
  const { argv, inline } = buildArgv(tool, args)
  return runWithInline(argv, inline, ctx)
}

/**
 * A tool's answer (docs/spec/agent-connector.md, Results and errors): the envelope, with
 * `tool` the MCP tool's name, is the first content block and the result's
 * `structuredContent`; prose, links and pictures follow it.
 */
async function toResult(
  outcome: Outcome,
  opts: {
    /** the MCP tool's name, the envelope's `tool` */
    name: string
    images?: boolean
    plainText?: boolean
    ctx: McpContext
    tools: ResolvedTool[]
    params?: { option: string; key: string }[]
    /** the files the call wrote: the only ones a remote client gets links for */
    written?: ReadonlySet<string>
  },
): Promise<CallToolResult> {
  const terms = opts.params && mcpMessageTerms(opts.params, opts.ctx.scratchDir)
  if (outcome.error) {
    const error = mcpEnvelope({ ...outcome.error, tool: opts.name }, opts.tools, terms)
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(error) }],
      structuredContent: { ...error },
    }
  }
  // downloads (they add their URLs to the result) and images come first, from the
  // result's own paths; then the wording
  const raw = outcome.ok
  const outputs =
    opts.ctx.mode === 'http' ? attachOutputs(raw, opts.ctx, opts.written ?? new Set()) : []
  const ok = mcpEnvelope({ ...raw, tool: opts.name }, opts.tools, terms)
  const content: CallToolResult['content'] = [
    { type: 'text', text: opts.plainText ? ok.summary : JSON.stringify(ok) },
    ...(ok.status === 'partial' ? [{ type: 'text' as const, text: partialSummary(ok) }] : []),
    ...outputs,
  ]
  if (opts.images) {
    const { images, omitted, scaled } = await imageBlocks(raw)
    content.push(...images)
    if (scaled)
      content.push({
        type: 'text',
        text: `${scaled} picture(s) attached smaller than the PNG on disk (long side at most 1568 px, 1 MB); the files keep their full size`,
      })
    if (omitted)
      content.push({
        type: 'text',
        text: `${omitted} more page(s) written to disk but not attached; render them one at a time`,
      })
  }
  return { content, structuredContent: { ...ok } }
}

/** A partial batch is not an error, so the model reads the lost ops spelled out after the envelope. */
function partialSummary(ok: JsonOk): string {
  const batch = ok.detail?.batch as BatchCounts | undefined
  const failures = (ok.detail?.failures as OpFailure[] | undefined) ?? []
  const head = batch
    ? `partial: ${batch.applied} of ${batch.total} ops applied, ${batch.failed} failed${batch.skipped ? `, ${batch.skipped} skipped` : ''}`
    : `partial: ${ok.summary}`
  const lines = failures.map((f) => `  op ${f.index} (${f.op}): ${f.message}`)
  return [head, ...lines].join('\n')
}

export interface ServeOptions extends ServerOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  log: (message: string) => void
}

/** Serves on stdin/stdout until the client closes the transport or stdin, or a signal. */
export async function serveStdio(opts: ServeOptions): Promise<void> {
  const ctx = createContext(opts)
  const transport = new StdioServerTransport()
  let stop = (): void => {}
  try {
    const server = await createMcpServer(ctx, opts)
    await new Promise<void>((resolve, reject) => {
      stop = resolve
      server.server.onclose = () => resolve()
      // the transport does not notice the client going away: without these the process
      // just ends and leaves its scratch folder in the OS temp dir
      process.stdin.once('end', stop)
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      server.connect(transport).catch(reject)
    })
  } finally {
    process.stdin.off('end', stop)
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    disposeContext(ctx)
  }
}
