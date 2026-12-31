// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { absolutePath, assertAllowed, writeOutput } from '../fs'
import { CliError, EXIT, jsonError, toJsonError, type JsonError } from '../result'
import { inTurn, runJson, type McpContext, type Outcome } from './run'
import type { ZodShape } from './tools'
import { LAYOUT_VARIANTS } from '@gladoffice/pipelines/slides/outline'
import type { LedgerItem, LedgerPage, PagesUsed } from '@gladoffice/artboard/agent/page-ledger'

/** the layout ids each page type takes, for the outline description (the check lists them too) */
const LAYOUTS = Object.entries(LAYOUT_VARIANTS)
  .map(([type, ids]) => `${type}: ${ids.join(', ')}`)
  .join('; ')

/**
 * The staged deck flow as tools. The deck directory is the state: style.md,
 * outline.json and pages/NN.json are exactly what `gladoffice slides check` and
 * `gladoffice create --spec <dir>` read, so a deck started here can be finished
 * from the command line and vice versa. Each tool refuses to run before the
 * stage it depends on exists, pages are written in outline order, and a page
 * that fails its check never replaces the file on disk.
 */
interface DeckTool {
  name: string
  description: string
  shape: ZodShape
  readOnly?: boolean
  run(args: Record<string, unknown>, ctx: McpContext): Promise<Outcome>
}

/** Path policy errors from the deck tools come back as the same JSON error a command would print. */
export async function runDeckTool(
  tool: DeckTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): Promise<Outcome> {
  try {
    return await tool.run(args, ctx)
  } catch (err) {
    const error =
      err instanceof CliError
        ? err
        : new CliError(EXIT.conversion, err instanceof Error ? err.message : String(err))
    return { error: toJsonError('deck', error) }
  }
}

const jsonObject = z.record(z.string(), z.unknown())

const DIR = z
  .string()
  .describe(
    'the deck folder (created if missing); style.md, outline.json, pages/ and deck.pptx live here',
  )

export const DECK_TOOLS: DeckTool[] = [
  {
    name: 'deck_start',
    description:
      'Stage 1 of a staged deck (longer or design-sensitive; a short deck is one create_pptx call): write the style sheet and the outline, check the outline, and get the design and spec guides back. Call once per deck, before any deck_page; fix every outline error it reports (call again) before writing pages. The result lists the pages to write, one deck_page call each.',
    shape: {
      dir: DIR,
      style: z
        .string()
        .describe(
          'style.md: the deck style sheet in Markdown, naming the palette as #RRGGBB colors, the fonts, the layout variants and one sentence of style; pages are checked against these colors',
        ),
      outline: jsonObject.describe(
        `the outline object: { "core_hook", "pages": [{ "title", "type": cover|content|data|closing, "layout", "brief" with the real figures, "image_queries": [] }] } (format: guide slides spec). layout by type: ${LAYOUTS}`,
      ),
    },
    async run(args, ctx) {
      const dir = deckDir(args.dir, ctx)
      // checked first, in the scratch dir: an outline with errors leaves the deck as it was
      const outline = JSON.stringify(args.outline, null, 2)
      const drafts = join(ctx.scratchDir, `deck-start-${Date.now()}`)
      mkdirSync(drafts, { recursive: true })
      writeFileSync(join(drafts, 'outline.json'), outline)
      writeFileSync(join(drafts, 'style.md'), String(args.style))
      let check: Outcome
      try {
        check = withCheckErrors(
          await runJson(['slides', 'check', join(drafts, 'outline.json')], ctx),
        )
      } finally {
        rmSync(drafts, { recursive: true, force: true })
      }
      if (check.error) {
        const { hint: _hint, notes: _notes, ...detail } = check.error.detail ?? {}
        return {
          error: {
            ...check.error,
            tool: 'deck',
            detail,
            suggestion:
              'fix every outline error in detail.issues and call deck_start again; nothing was written',
          },
        }
      }
      mkdirSync(join(dir, 'pages'), { recursive: true })
      writeOutput(join(dir, 'style.md'), String(args.style))
      writeOutput(join(dir, 'outline.json'), outline)
      const [design, spec] = await Promise.all([
        runJson(['guide', 'slides', 'design', '--surface', 'mcp'], ctx),
        runJson(['guide', 'slides', 'spec', '--surface', 'mcp'], ctx),
      ])
      const pages = outlinePages(dir)
      return {
        ok: {
          ...check.ok,
          detail: {
            ...check.ok.detail,
            deck: dir,
            pages: pages.map((title, index) => ({ index, title, file: pageFile(dir, index) })),
            guides: { design: design.ok?.summary ?? null, spec: spec.ok?.summary ?? null },
            hint: `write page 0 ("${pages[0] ?? ''}") with deck_page; one page per call, in order, re-reading style.md's palette and the page's outline entry each time`,
          },
        },
      }
    },
  },
  {
    name: 'deck_page',
    description:
      'Stage 2: one page spec for outline entry `index`, checked against that entry and the style sheet; a failing page is not written. One page per call, in outline order (the next missing page, or an earlier one to rewrite). Fix the audit, outline and off-palette findings it lists (call again with the same index) until all are empty. Refuses to run before deck_start.',
    shape: {
      dir: DIR,
      index: z.number().int().nonnegative().describe('0-based outline page index'),
      page: jsonObject.describe(
        'the one-page spec object { "title", "type", "layout", "elements": [...] } echoing the outline entry\'s title, type and layout (format: guide slides spec)',
      ),
    },
    async run(args, ctx) {
      const dir = deckDir(args.dir, ctx)
      const started = requireOutline(dir)
      if (started) return started
      const pages = outlinePages(dir)
      const index = Number(args.index)
      const range = pageInRange(index, pages.length)
      if (range) return range
      const before = missingPages(dir, pages.length)
      const next = before[0]
      if (next !== undefined && index > next) {
        return fail(
          'invalid_argument',
          `page ${index} comes after missing page ${next}; pages are written in outline order`,
          { missing_pages: before },
          `write page ${next} ("${pages[next] ?? ''}") first`,
        )
      }
      const check = await checkPending(dir, index, args.page, ctx)
      const missing = missingPages(dir, pages.length)
      const progress = {
        deck: dir,
        page: index,
        file: pageFile(dir, index),
        missing_pages: missing,
      }
      if (check.error) {
        return {
          error: {
            ...check.error,
            detail: { ...check.error.detail, ...progress, kept: false },
            suggestion:
              check.error.suggestion ?? 'fix the page and call deck_page again with the same index',
          },
        }
      }
      // the page is kept, but its findings come first (the tool description says so)
      const d = check.ok.detail as {
        audit?: unknown[]
        outline?: { findings?: unknown[] } | null
        style?: { offPalette?: unknown[] } | null
      }
      const open =
        (d.audit?.length ?? 0) +
        (d.outline?.findings?.length ?? 0) +
        (d.style?.offPalette?.length ?? 0)
      const then = open
        ? `fix the ${open} finding(s) above (audit, outline, style.offPalette) and call deck_page again with index ${index}; then ${missing.length ? `page ${missing[0]}` : 'deck_build'}`
        : missing.length
          ? `write page ${missing[0]} ("${pages[missing[0]!] ?? ''}") with deck_page`
          : 'every page has a file: build with deck_build'
      let used: PagesUsed | undefined
      try {
        used = await deckUsed(dir)
      } catch {
        // a page file edited by hand: the page just written stays, without the overview
      }
      return {
        ok: {
          ...check.ok,
          detail: { ...check.ok.detail, ...progress, ...(used ? { used } : {}), hint: then },
        },
      }
    },
  },
  {
    name: 'deck_build',
    description:
      'Stage 3: build the .pptx from the checked pages. Refuses while an outline page has no file or a page disagrees with its entry. Then check it with slides_audit and slides_read; fix a page with deck_replace. At most two fix rounds.',
    shape: {
      dir: DIR,
      force: z.boolean().optional().describe('overwrite an existing out file'),
      out: z
        .string()
        .optional()
        .describe('output .pptx path (default: <dir>/deck.pptx, overwritten on rebuild)'),
    },
    async run(args, ctx) {
      const dir = deckDir(args.dir, ctx)
      const started = requireOutline(dir)
      if (started) return started
      const missing = missingPages(dir, outlinePages(dir).length)
      if (missing.length) {
        return fail(
          'missing_argument',
          `pages ${missing.join(', ')} have no file yet`,
          { missing_pages: missing },
          'write them with deck_page before building',
        )
      }
      const out = args.out
        ? assertAllowed(resolvePath(String(args.out), ctx), ctx.env, 'write')
        : join(dir, 'deck.pptx')
      const argv = [
        'create',
        '--type',
        'pptx',
        '--spec',
        join(dir, 'pages'),
        '--outline',
        join(dir, 'outline.json'),
        '--out',
        out,
      ]
      if (!args.out || args.force) argv.push('--force')
      const built = await runJson(argv, ctx)
      if (built.error) return built
      return {
        ok: {
          ...built.ok,
          detail: {
            ...built.ok.detail,
            deck: dir,
            hint: `slides_audit ${out} for geometry, slides_read to confirm the text; deck_replace rebuilds one page from a corrected spec`,
          },
        },
      }
    },
  },
  {
    name: 'deck_replace',
    description:
      'Fix round: rewrite one page spec, check it against its outline entry and the style sheet, and rebuild only that slide of the built deck; slide ids and incoming links stay intact. A failed check leaves the page file and the deck as they were.',
    shape: {
      dir: DIR,
      index: z.number().int().nonnegative().describe('0-based page (slide) to rebuild'),
      page: jsonObject.describe('the corrected one-page spec object'),
      pptx: z.string().optional().describe('the built deck (default: <dir>/deck.pptx)'),
    },
    async run(args, ctx) {
      const dir = deckDir(args.dir, ctx)
      const started = requireOutline(dir)
      if (started) return started
      const pages = outlinePages(dir)
      const index = Number(args.index)
      const range = pageInRange(index, pages.length)
      if (range) return range
      const pptx = args.pptx
        ? assertAllowed(resolvePath(String(args.pptx), ctx), ctx.env, 'read')
        : join(dir, 'deck.pptx')
      if (!existsSync(pptx)) {
        return fail('file_not_found', `no built deck at ${pptx}`, undefined, 'run deck_build first')
      }
      const check = await checkPending(dir, index, args.page, ctx)
      if (check.error) {
        return { error: { ...check.error, detail: { ...check.error.detail, kept: false } } }
      }
      const argv = ['slides', 'replace', pptx, '--slide', String(index)]
      const replaced = await inTurn(pptx, ctx, () =>
        runJson([...argv, '--spec', pageFile(dir, index)], ctx),
      )
      if (replaced.error) return replaced
      return {
        ok: {
          ...replaced.ok,
          detail: {
            ...replaced.ok.detail,
            check: check.ok.detail,
            hint: `slides_audit ${pptx} with slide ${index} to confirm`,
          },
        },
      }
    },
  },
]

/**
 * The page is checked from a `.pending` file beside the real one (so
 * `slides check` finds outline.json and style.md as usual) and only renamed
 * into place when it passes; a failing spec leaves the previous file alone.
 */
async function checkPending(
  dir: string,
  index: number,
  page: unknown,
  ctx: McpContext,
): Promise<Outcome> {
  const file = pageFile(dir, index)
  const pending = assertAllowed(`${file}.pending`, ctx.env, 'write')
  writeOutput(pending, JSON.stringify(page, null, 2))
  try {
    const check = withCheckErrors(
      await runJson(['slides', 'check', pending, '--page', String(index)], ctx),
    )
    if (check.ok) renameSync(pending, file)
    // the messages name the page file, not the scratch name it was checked under
    const named = (text: string) => text.split(basename(pending)).join(basename(file))
    if (check.ok) check.ok.summary = named(check.ok.summary)
    if (check.error) check.error.message = named(check.error.message)
    return check
  } finally {
    rmSync(pending, { force: true })
  }
}

/**
 * `slides check` exits 0 with its findings, like every checker (agent-connector.md, Results
 * and errors); a stage keeps nothing while `detail.counts.error` is not 0.
 */
function withCheckErrors(check: Outcome): Outcome {
  const errors = (check.ok?.detail?.counts as { error?: number } | undefined)?.error ?? 0
  if (!check.ok || !errors) return check
  return {
    error: jsonError(check.ok.tool, 'invalid_argument', check.ok.summary, {
      detail: check.ok.detail,
    }),
  }
}

function resolvePath(path: string, ctx: McpContext): string {
  return absolutePath(path, ctx)
}

/**
 * The deck folder, inside GLADOFFICE_ALLOWED_ROOTS when that is set: everything the tools
 * write lives under it. The files the tools write there are checked too, so a link in the
 * folder cannot carry a write out of the roots (security review 2026-11-13).
 */
function deckDir(raw: unknown, ctx: McpContext): string {
  const dir = assertAllowed(resolvePath(String(raw), ctx), ctx.env, 'write')
  for (const name of ['style.md', 'outline.json', 'pages'])
    assertAllowed(join(dir, name), ctx.env, 'write')
  return dir
}

function pageFile(dir: string, index: number): string {
  return join(dir, 'pages', `${String(index + 1).padStart(2, '0')}.json`)
}

type SpecElement = Record<'type', string> &
  Record<'x' | 'y' | 'w' | 'h', number> & {
    fill?: string
    paragraphs?: { align?: string; runs?: { sizePt?: number; font?: string }[] }[]
  }

const SPEC_KINDS: Record<string, LedgerItem['kind']> = {
  text: 'text',
  shape: 'shape',
  image: 'picture',
  chart: 'chart',
  table: 'table',
}

/** What the pages written so far use (docs/spec/agent-editors.md, What the pages use). */
async function deckUsed(dir: string) {
  const { pagesUsed } = await import('@gladoffice/artboard/agent/page-ledger')
  const files = readdirSync(join(dir, 'pages')).filter((f) => f.endsWith('.json'))
  files.sort((a, b) => parseInt(a) - parseInt(b))
  return pagesUsed(
    files.map((file): LedgerPage => {
      const page = JSON.parse(readFileSync(join(dir, 'pages', file), 'utf8')) as {
        background?: string
        elements?: SpecElement[]
      }
      return {
        width: 1280,
        height: 720,
        ground: page.background,
        items: (page.elements ?? []).flatMap((el): LedgerItem[] => {
          const kind = SPEC_KINDS[el.type]
          if (!kind) return []
          const [first] = el.paragraphs ?? []
          const runs = (el.paragraphs ?? []).flatMap((p) => p.runs ?? [])
          return [
            {
              kind,
              box: [el.x, el.y, el.w, el.h],
              size: Math.max(0, ...runs.map((run) => run.sizePt ?? 0)),
              font: runs[0]?.font,
              align: first?.align ?? 'left',
              fill: el.fill,
            },
          ]
        }),
      }
    }),
  )
}

function pageInRange(index: number, count: number): Outcome | null {
  if (index < count) return null
  return fail('out_of_range', `the outline has ${count} pages; index ${index} has no entry`, {
    valid_range: [0, count - 1],
  })
}

function outlinePages(dir: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(join(dir, 'outline.json'), 'utf-8')) as {
      pages?: { title?: unknown }[]
    }
    return (raw.pages ?? []).map((p) => (typeof p?.title === 'string' ? p.title : ''))
  } catch {
    return []
  }
}

/** Outline indexes whose page file is missing; extra files beyond the outline are the build's problem. */
function missingPages(dir: string, count: number): number[] {
  const present = new Set(
    existsSync(join(dir, 'pages'))
      ? readdirSync(join(dir, 'pages')).filter((f) => f.endsWith('.json'))
      : [],
  )
  const missing: number[] = []
  for (let i = 0; i < count; i++) {
    if (!present.has(`${String(i + 1).padStart(2, '0')}.json`)) missing.push(i)
  }
  return missing
}

function requireOutline(dir: string): Outcome | null {
  if (existsSync(join(dir, 'outline.json'))) return null
  return fail(
    'missing_argument',
    `${dir} has no outline.json`,
    undefined,
    'call deck_start with the style sheet and the outline first',
  )
}

function fail(
  reason: JsonError['code'],
  message: string,
  detail?: Record<string, unknown>,
  suggestion?: string,
): Outcome {
  return { error: jsonError('deck', reason, message, { suggestion, detail }) }
}
