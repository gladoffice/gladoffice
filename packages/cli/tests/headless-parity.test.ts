// SPDX-License-Identifier: Apache-2.0
// Reverse parity (docs/spec/agent-editors.md, Headless parity): every tool and op of the Docs,
// Sheets, Image, Slides (pptx) and PDF assistants, and every target of the conversion table,
// runs without the app, or is on headless-parity.json with its reason. The gap list only
// shrinks: a gap that closes must leave it, and `max` comes down with it. The PDF assistant's
// own names are checked in apps/pdf/tests/app/headless-parity.test.ts.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { REFERENCE_TOOLS } from '@gladoffice/docs-core/ai/reference-tools'
import { imageOps } from '@gladoffice/image-editor/agent'
import { conversions } from '@gladoffice/platform/conversions'
import { camelCase, type GuideDomain } from '@gladoffice/platform/op-catalog'
import { allRoutes } from '../src/commands/convert'
import { DATA_EXPORTS } from '../src/exports/data-routes'
import { loadCatalog } from '../src/commands/guide-run'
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
const OWNER_ADDED = ['inspect:pdf', 'clean:pdf', 'slides:restyle_design', 'image:recognizeText']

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
  const sheets = await loadCatalog('sheets')
  return {
    docs: [...DOCS_APP_TOOLS, ...REFERENCE_TOOLS].map((tool) => tool.name),
    // the workbook tools and every op of propose_operations (refused ones included)
    sheets: [...sheetsAppTools(), ...sheets.ops.map((entry) => entry.op)],
    // the assistant's tools and every op of its image_apply
    image: [...imageAppTools(), ...imageOps().map((def) => def.op)],
    // a deck's design ops are design_apply's, under the stricter catalog parity
    slides: slidesAppTools(),
  }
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
      .filter(({ id, ext }) => {
        const owned = id !== ext && targets.some((t) => t.id === ext && t.ext === ext)
        const name = owned ? id : ext
        return ext !== opens[0] && !own(opens).some((from) => routed(kind, from, name))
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
    expect(Object.values(parity.gaps).every((reason) => reason.trim().length > 0)).toBe(true)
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
  })
})
