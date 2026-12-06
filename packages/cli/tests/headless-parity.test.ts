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
import { loadCatalog } from '../src/commands/guide-run'
import { TOOLS } from '../src/mcp/tools'
import { IN_APP_TOOLS } from '../src/surface'
import { sheetsAppTools } from './app-tool-names'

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

/** the in-app names per domain; the PDF assistant's are checked in apps/pdf */
async function inApp(): Promise<Record<Exclude<Domain, 'pdf'>, string[]>> {
  const sheets = await loadCatalog('sheets')
  return {
    docs: [...DOCS_APP_TOOLS, ...REFERENCE_TOOLS].map((tool) => tool.name),
    // the workbook tools and every op of propose_operations (refused ones included)
    sheets: [...sheetsAppTools(), ...sheets.ops.map((entry) => entry.op)],
    image: imageOps().map((def) => def.op),
    slides: [...IN_APP_TOOLS],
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
  return conversions.flatMap(({ kind, opens, targets }) =>
    targets
      .filter(({ id, ext }) => {
        const owned = id !== ext && targets.some((t) => t.id === ext && t.ext === ext)
        const name = owned ? id : ext
        return ext !== opens[0] && !own(opens).some((from) => routes[from]?.includes(name))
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

  it('the gap list only shrinks', () => {
    expect(Object.values(parity.gaps).every((reason) => reason.trim().length > 0)).toBe(true)
    expect(Object.keys(parity.gaps).length).toBe(parity.max)
    // no gap the baseline does not have: a new gap needs the owner's reason, not a higher max.
    // The baseline is `next`'s list, or before the list reaches `next` the list as first
    // committed; a checkout with neither (a shallow CI clone) has the count only.
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: import.meta.dirname,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    const file = 'packages/cli/tests/headless-parity.json'
    let before: Parity | undefined
    for (const at of [
      () => `next:${file}`,
      () =>
        `${git('log', '--diff-filter=A', '--format=%H', '--', 'headless-parity.json').trim().split('\n').at(-1)}:${file}`,
    ])
      try {
        before ??= JSON.parse(git('show', at())) as Parity
      } catch {
        // not in this checkout: the next baseline
      }
    // a family the baseline did not guard yet (`clean:`) widens the guard and brings its gaps
    const family = (key: string) => key.split(':')[0]
    const guarded = new Set(Object.keys(before?.gaps ?? {}).map(family))
    if (before)
      expect(
        Object.keys(parity.gaps).filter(
          (key) => guarded.has(family(key)) && !(key in before!.gaps),
        ),
      ).toEqual([])
  })

  it('every PDF hidden-data category clean does not remove is a listed gap, and no other', async () => {
    const { PDF_CLEANABLE, PDF_HIDDEN_CATEGORIES } = await import('@gladoffice/pdf/headless')
    const refused = PDF_HIDDEN_CATEGORIES.filter((c) => !PDF_CLEANABLE.includes(c)).map(
      (c) => `clean:pdf:${c}`,
    )
    expect(Object.keys(parity.gaps).filter((key) => key.startsWith('clean:'))).toEqual(refused)
  })
})
