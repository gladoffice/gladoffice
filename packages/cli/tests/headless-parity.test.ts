// SPDX-License-Identifier: Apache-2.0
// Reverse parity (docs/spec/agent-editors.md, Headless parity): every tool and op of the Docs,
// Sheets, Image, Slides (pptx) and PDF assistants, and every target of the conversion table,
// runs without the app, or is on headless-parity.json with its reason; so does the other
// direction (every headless op is the assistant's, or an `appGaps` entry), and a UI command no
// AI surface offers is a `notOffered` entry naming its coverage id. The lists only shrink (a
// `notOffered` entry may also come with a dated owner decision, OWNER_NOT_OFFERED): a gap that
// closes must leave, and `max` comes down with it. The PDF assistant's own names are
// checked in apps/pdf/tests/app/headless-parity.test.ts.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { REFERENCE_TOOLS } from '@gladoffice/docs-core/ai/reference-tools'
import { imageOps } from '@gladoffice/image-editor/agent'
import { needsPictures } from '@gladoffice/artboard/agent/picture-ops'
import { createBlankPptx, openPptx } from '@gladoffice/pptx-engine'
import { runTxn } from '@gladoffice/pptx-ops'
import { conversions } from '@gladoffice/platform/conversions'
import { camelCase, snakeCase, type GuideDomain } from '@gladoffice/platform/op-catalog'
import { allRoutes } from '../src/commands/convert'
import { GUIDE_DOMAINS } from '../src/commands/guide'
import { DATA_EXPORTS } from '../src/exports/data-routes'
import { loadCatalog } from '../src/commands/guide-run'
import { docsToolName } from '../src/formats/docx-catalog'
import { DOC_INFO_OP } from '../src/formats/doc-info'
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { TOOLS } from '../src/mcp/tools'
import { imageAppTools, sheetsAppTools, slidesAppTools } from './app-tool-names'

// every tool and route, the switched-off ones too (docs/spec/architecture.md, Feature switches)
vi.mock(import('@gladoffice/platform/features'), async (original) => ({
  ...(await original()),
  FEATURE_3D: true,
  FEATURE_BETA_FORMATS: true,
}))

interface Parity {
  max: number
  /** `<domain>:<in-app name>` → the headless tool or op that does the same, or `n/a: <why>` */
  same: Record<string, string>
  /** `<domain>:<in-app name>` (`convert:<kind>:<target>`) → why it is not headless yet */
  gaps: Record<string, string>
  /** `<domain>:<headless op>` the in-app assistant lacks → why */
  appGaps: Record<string, string>
  /** `<coverage area>:<command id>` (`<prefix>*` for a group) offered by no AI surface → why */
  notOffered: Record<string, string>
  /** `slides:<engine op>` that every surface refuses → why */
  notRun: Record<string, string>
}
const parity = JSON.parse(
  readFileSync(join(import.meta.dirname, 'headless-parity.json'), 'utf8'),
) as Parity

/**
 * Gaps added after the baseline, each with its decision: inspect and clean of a PDF moved to
 * Beta (owner decision 2026-12-06; pdf-clean.test.ts checks both refuse), and the Slides
 * assistant's restyle_design, which the guard lists since it reads the assistant's own
 * catalogue (Codex review cli-parity-all r1; owner informed), and the image editor's
 * recognizeText, new for the agent and offered through the live connection (owner correction
 * 2026-12-07: OCR is offered to AI).
 */
const OWNER_ADDED = [
  'inspect:pdf',
  'clean:pdf',
  'slides:restyle_design',
  // listed when the guard began reading the CLI's refused ops, the Sheets dock's own tools and
  // a kind's own format as a target (ai-parity audit 2026-12-07, Guard holes 3 to 5)
  'design:addEquation',
  'design:setEquation',
  'convert:ebook:epub',
  'convert:video:mp4',
  'convert:model:glb',
  'convert:scene3d:glb',
  'image:recognizeText',
  // Colorize's 130 MB model runs in the app (docs/research/beta-plans/photo-ai.md, D7; owner
  // decisions 2026-12-10)
  'image:colorize',
]

/** owner decisions that added UI commands to notOffered, with how many keys each added; a new entry's reason ends with one */
const OWNER_NOT_OFFERED: Record<string, number> = {
  // the 14 allowlist candidates of the parity recount (../tmp/parity-recount/GAPS.md)
  '(owner decision, 2026-12-09)': 36,
}

const DOMAINS = ['docs', 'sheets', 'image', 'slides', 'pdf'] as const
type Domain = (typeof DOMAINS)[number]
const mcpTools = new Set(TOOLS.map((tool) => tool.name))

/** the names an outside agent can call for a domain: MCP tools and the ops its apply runs */
async function headless(domain: Domain): Promise<Set<string>> {
  const catalog = await loadCatalog(domain as GuideDomain)
  return new Set([
    ...mcpTools,
    ...catalog.ops.filter((entry) => entry.available !== false).map((entry) => entry.op),
  ])
}
const covers = (names: Set<string>, name: string) => names.has(name) || names.has(camelCase(name))

const PARITY_FILE = 'packages/cli/tests/headless-parity.json'
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: import.meta.dirname,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })

/**
 * The list a change starts from. GLADOFFICE_PARITY_BASE names the change's base revision (CI:
 * a pull request's merge-commit first parent, the push's previous tip, else HEAD^1); it must be readable, and a base
 * without the list means this change adds it. Without it: `next`'s list, else the list as
 * first committed (not in a shallow clone, whose first commit is this one). Undefined when
 * the checkout has none.
 */
function baseline(env: NodeJS.ProcessEnv = process.env): Parity | undefined {
  const base = env.GLADOFFICE_PARITY_BASE
  if (base) {
    git('cat-file', '-e', `${base}^{commit}`)
    const listed = git('ls-tree', '--full-tree', '--name-only', base, '--', PARITY_FILE).trim()
    return listed ? (JSON.parse(git('show', `${base}:${PARITY_FILE}`)) as Parity) : parity
  }
  for (const at of [
    () => 'next',
    () => {
      if (git('rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error()
      const first = git('log', '--diff-filter=A', '--format=%H', '--', 'headless-parity.json')
      return first.trim().split('\n').at(-1)!
    },
  ])
    try {
      return JSON.parse(git('show', `${at()}:${PARITY_FILE}`)) as Parity
    } catch {
      // not in this checkout: the next baseline
    }
  return undefined
}

/** the MCP tools that open a domain's files (Slides edits a deck as a design: convert --to glad) */
const DOMAIN_TOOLS: Record<Domain, RegExp> = {
  docs: /^(docs_|create_docx$)/,
  sheets: /^(sheet_|create_xlsx$)/,
  image: /^image_/,
  slides: /^(slides_|deck_|design_|create_pptx$)/,
  pdf: /^pdf_/,
}
/** tools for any domain's file, or for none (a library search, the guide) */
const SHARED_TOOLS =
  /^(render|convert|export|inspect|clean|info|guide|design_pictures|svg_asset_search)$/

/** `same` entries whose twin is an MCP tool of another domain: it cannot open this one's files */
function wrongTwins(same: Record<string, string>): string[] {
  return Object.entries(same)
    .filter(([key, twin]) => {
      const domain = key.split(':')[0] as Domain
      return (
        DOMAIN_TOOLS[domain] &&
        mcpTools.has(twin) &&
        !DOMAIN_TOOLS[domain].test(twin) &&
        !SHARED_TOOLS.test(twin)
      )
    })
    .map(([key, twin]) => `${key} → ${twin}`)
}

/** the in-app names per domain; the PDF assistant's are checked in apps/pdf */
async function inApp(): Promise<Record<Exclude<Domain, 'pdf'>, string[]>> {
  return {
    docs: [...DOCS_APP_TOOLS, ...REFERENCE_TOOLS].map((tool) => tool.name),
    // the workbook tools and every op propose_operations takes: the workbook DSL's, and the
    // Info op the dock runs itself (shared-agent.ts)
    sheets: [
      ...sheetsAppTools(),
      ...workbookOperationSchema.options.map((option) => camelCase(option.shape.op.value)),
      DOC_INFO_OP,
    ],
    // the assistant's tools and every op of its image_apply
    image: [...imageAppTools(), ...imageOps().map((def) => def.op)],
    // a deck's design ops are design_apply's, under the stricter catalog parity
    slides: slidesAppTools(),
  }
}

/**
 * `<domain>:<op>` of every op a domain's apply refuses (`available: false`, "needs the app"),
 * in every guide domain: the catalog keeps the name, so the name checks above pass it
 */
async function refusedOps(): Promise<string[]> {
  const out: string[] = []
  for (const domain of GUIDE_DOMAINS) {
    const catalog = await loadCatalog(domain)
    for (const entry of catalog.ops)
      // a design's equations are drawn by the app before the batch runs (picture-ops.ts); the
      // CLI's apply refuses them though its catalogue lists them (its cut-outs run here)
      if (
        entry.available === false ||
        (domain === 'design' && entry.op !== 'removeBackground' && needsPictures([entry]))
      )
        out.push(`${domain}:${entry.op}`)
  }
  return out
}

/**
 * `<domain>:<op>` of every headless op the domain's in-app assistant lacks (the CLI → agent
 * direction); Slides edits a .pptx as a design, compared by the catalog parity instead
 */
async function headlessOnly(): Promise<string[]> {
  const names = await inApp()
  // apply_ops names its ops in its description: the block ops plus importDesignMd and setDocumentInfo
  const applyOps = DOCS_APP_TOOLS.find((tool) => tool.name === 'apply_ops')?.description ?? ''
  const docsOps = /one atomic transaction[^:]*: ([^.]+)\. /.exec(applyOps)?.[1]?.split(', ')
  if (!docsOps?.includes('setDocumentInfo')) throw new Error("apply_ops' op list moved")
  const out: string[] = []
  for (const domain of ['docs', 'sheets', 'image'] as const) {
    const app = new Set([...names[domain], ...(domain === 'docs' ? docsOps : [])])
    const has = (name: string) =>
      app.has(name) || app.has(camelCase(name)) || app.has(snakeCase(name))
    for (const entry of (await loadCatalog(domain)).ops) {
      const name = domain === 'docs' ? docsToolName(entry.op) : entry.op
      if (entry.available !== false && !has(name)) out.push(`${domain}:${entry.op}`)
    }
  }
  return out
}

/** every command id of a coverage area (docs/testing/coverage/<area>.json) */
function coverageIds(area: string): string[] {
  const file = join(import.meta.dirname, '../../../docs/testing/coverage', `${area}.json`)
  const map = JSON.parse(readFileSync(file, 'utf8')) as { commands: { id: string }[] }
  return map.commands.map((c) => c.id)
}

/** `notOffered` keys that name no coverage command (`<prefix>*` names at least one) */
function unknownCommands(keys: string[]): string[] {
  return keys.filter((key) => {
    const at = key.indexOf(':')
    const [area, id] = [key.slice(0, at), key.slice(at + 1)]
    const ids = coverageIds(area)
    return id.endsWith('*') ? !ids.some((c) => c.startsWith(id.slice(0, -1))) : !ids.includes(id)
  })
}

/**
 * `convert:<kind>:<target>` of every conversion-table target no CLI route writes; a target
 * whose extension another target of its kind owns (handouts, a docx) needs a route by its id
 */
function conversionGaps(): string[] {
  const routes = allRoutes(true)
  // a kind's routes start from its own files, not another kind's it also opens (Code & Text
  // opens an .svg as text; the svg's routes are the SVG editor's)
  const firsts = new Set(conversions.map(({ opens }) => opens[0]))
  const own = (opens: readonly string[]) =>
    opens.filter((from) => from === opens[0] || !firsts.has(from))
  // and are its editor's: Code & Text's data Save As (.csv → .json) is no workbook export
  const routed = (kind: string, from: string, to: string) =>
    !!routes[from]?.includes(to) && (kind === 'code' || !DATA_EXPORTS.routes[from]?.includes(to))
  return conversions.flatMap(({ kind, opens, targets }) =>
    targets
      .filter(({ id, ext, from: only }) => {
        const owned = id !== ext && targets.some((t) => t.id === ext && t.ext === ext)
        const name = owned ? id : ext
        // a target in the kind's own format converts the other formats it opens (FB2 → EPUB);
        // one the editor offers only for that format itself converts nothing (a .ppsx's own type)
        const itself = only?.length === 1 && only[0] === ext
        const sources = itself ? [] : own(opens).filter((from) => from !== ext)
        return sources.length > 0 && !sources.some((from) => routed(kind, from, name))
      })
      .map(({ id }) => `convert:${kind}:${id}`),
  )
}

describe('headless parity', () => {
  it('every in-app tool and op runs headless, has a headless twin or is a listed gap', async () => {
    const missing: string[] = []
    const known = new Set<string>()
    for (const [domain, names] of Object.entries(await inApp())) {
      const can = await headless(domain as Domain)
      for (const name of names) {
        const key = `${domain}:${name}`
        known.add(key)
        if (!covers(can, name) && !parity.same[key] && !parity.gaps[key]) missing.push(key)
      }
    }
    // add the headless op, or a gap with the owner's reason (the list only shrinks)
    expect(missing).toEqual([])
    // every listed name is still an in-app tool or op
    const listed = [...Object.keys(parity.same), ...Object.keys(parity.gaps)]
    expect(
      listed.filter((key) => /^(docs|sheets|image|slides):/.test(key) && !known.has(key)),
    ).toEqual([])
  })

  it('every conversion-table target has a CLI route or is a listed gap', () => {
    const gaps = conversionGaps()
    expect(gaps.filter((key) => !parity.gaps[key] && !parity.same[key])).toEqual([])
    // a route that now exists leaves the list; a twin is an MCP tool
    const listed = Object.keys(parity.gaps).filter((key) => key.startsWith('convert:'))
    expect(listed.filter((key) => !gaps.includes(key))).toEqual([])
    const twins = Object.entries(parity.same).filter(([key]) => key.startsWith('convert:'))
    expect(twins.filter(([key, twin]) => !gaps.includes(key) || !mcpTools.has(twin))).toEqual([])
  })

  it('every twin is a headless tool or op, and every listed gap is still a gap', async () => {
    const wrongTwin: string[] = []
    const closed: string[] = []
    for (const domain of DOMAINS) {
      const can = await headless(domain)
      for (const [key, twin] of Object.entries(parity.same))
        if (key.startsWith(`${domain}:`) && !twin.startsWith('n/a: ') && !can.has(twin))
          wrongTwin.push(`${key} → ${twin}`)
      for (const key of Object.keys(parity.gaps))
        if (key.startsWith(`${domain}:`) && covers(can, key.slice(domain.length + 1)))
          closed.push(key)
    }
    expect(wrongTwin).toEqual([])
    // remove a closed gap from headless-parity.json and lower max
    expect(closed).toEqual([])
  })

  it('every op an apply refuses is a listed gap, and every listed one is still refused', async () => {
    const refused = await refusedOps()
    expect(refused.filter((key) => !parity.gaps[key] && !parity.same[key])).toEqual([])
    // the domains the name checks above do not walk: their gaps are refused ops only
    const others = GUIDE_DOMAINS.filter((d) => !(DOMAINS as readonly string[]).includes(d))
    const listed = Object.keys(parity.gaps).filter((key) =>
      others.some((d) => key.startsWith(`${d}:`)),
    )
    expect(listed.filter((key) => !refused.includes(key))).toEqual([])
  })

  it('an engine op that no surface runs is in no catalogue, and its apply refuses it', async () => {
    const offered = (await loadCatalog('slides')).ops.map((entry) => entry.op)
    const opened = await openPptx(await createBlankPptx())
    expect(Object.keys(parity.notRun)).toEqual(['slides:setRedaction'])
    for (const op of Object.keys(parity.notRun).map((key) => key.slice('slides:'.length))) {
      expect(offered).not.toContain(op)
      const { applied, failures } = runTxn(opened, { ops: [{ op, target: { slide: 0 } }] })
      expect(applied).toBe(false)
      expect(failures![0]!.error).toContain(`op "${op}" is not offered`)
    }
  })

  it('every headless op is in the in-app assistant or a listed app gap', async () => {
    const only = await headlessOnly()
    expect(only.filter((key) => !parity.appGaps[key])).toEqual([])
    // an op the assistant gained leaves the list
    expect(Object.keys(parity.appGaps).filter((key) => !only.includes(key))).toEqual([])
  })

  it('every command no AI surface offers names a command of the coverage map', () => {
    expect(unknownCommands(Object.keys(parity.notOffered))).toEqual([])
    expect(unknownCommands(['docs:insert.shape', 'docs:living.*', 'artboard:living.*'])).toEqual([
      'docs:living.*',
    ])
  })

  it("a twin is one of the domain's own tools or a shared one", () => {
    expect(wrongTwins({ 'slides:read_notes': 'docs_read' })).toEqual([
      'slides:read_notes → docs_read',
    ])
    expect(wrongTwins({ 'slides:add_slide': 'design_apply', 'image:x': 'render' })).toEqual([])
    expect(wrongTwins(parity.same)).toEqual([])
  })

  it('the baseline is the list at GLADOFFICE_PARITY_BASE, and an unreadable base fails', () => {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: import.meta.dirname,
      encoding: 'utf8',
    }).trim()
    const atHead = JSON.parse(
      execFileSync('git', ['show', `HEAD:${PARITY_FILE}`], {
        cwd: import.meta.dirname,
        encoding: 'utf8',
      }),
    ) as Parity
    expect(baseline({ GLADOFFICE_PARITY_BASE: head })?.gaps).toEqual(atHead.gaps)
    expect(() => baseline({ GLADOFFICE_PARITY_BASE: '0'.repeat(40) })).toThrow()
  })

  it('the gap list only shrinks', () => {
    // a decision's keys are pinned: a forged reason adds one more
    for (const [decision, count] of Object.entries(OWNER_NOT_OFFERED))
      expect(Object.values(parity.notOffered).filter((r) => r.endsWith(decision))).toHaveLength(
        count,
      )
    const reasons = [parity.gaps, parity.appGaps, parity.notOffered, parity.notRun].flatMap(
      Object.values,
    )
    expect(reasons.every((reason) => reason.trim().length > 0)).toBe(true)
    expect(Object.keys(parity.gaps).length).toBe(parity.max)
    // no gap the baseline does not have: a new gap needs the owner's reason, not a higher max
    const before = baseline()
    if (!before && process.env.GLADOFFICE_PARITY_NO_BASE === '1') return
    expect(
      before,
      'no baseline list: set GLADOFFICE_PARITY_BASE, fetch next, or set GLADOFFICE_PARITY_NO_BASE=1',
    ).toBeDefined()
    expect(
      Object.keys(parity.gaps).filter(
        (key) => !(key in before!.gaps) && !OWNER_ADDED.includes(key),
      ),
    ).toEqual([])
    // the two later lists: a base without one is the change that adds it
    for (const list of ['appGaps', 'notOffered'] as const)
      if (before![list])
        expect(
          Object.entries(parity[list])
            .filter(([key]) => !(key in before![list]))
            .filter(
              ([, reason]) =>
                list !== 'notOffered' ||
                !Object.keys(OWNER_NOT_OFFERED).some((d) => reason.endsWith(d)),
            )
            .map(([key]) => key),
        ).toEqual([])
  })
})
