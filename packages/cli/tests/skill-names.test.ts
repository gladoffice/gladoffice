// SPDX-License-Identifier: Apache-2.0
// The skill names only what exists (docs/spec/agent-connector.md#the-skill): the reverse of
// help-sync.test.ts, which checks that every command appears in the skill. Follows the
// vocabulary of mcp-wording.test.ts.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { textTools } from '@gladoffice/code/agent/tools'
import { musicTools } from '@gladoffice/music/agent/surface'
import { audioTools } from '@gladoffice/audio/agent/surface'
import { subtitleTools } from '@gladoffice/subtitles/agent/surface'
import { artboardTools } from '@gladoffice/artboard/agent/tools'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import type { GuideDomain } from '../src/op-catalog'
import { EXIT_CODES } from '../src/result'
import { IN_APP_TOOLS } from '../src/surface'
import { tempDir } from './helpers'

// the skill describes the release build (docs/spec/agent-connector.md#the-skill): checked with
// the Alpha switches, 3D off, SVG and Video on (docs/spec/architecture.md, Feature switches)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: true,
}))

const REPO = resolve(__dirname, '../../..')
const SKILL_DIR = join(REPO, 'skills/gladoffice')
const ENTRY = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8')
const REFERENCES = readdirSync(SKILL_DIR)
  .filter((name) => name !== 'SKILL.md')
  .sort()
// the entry file and its reference files read as one text (docs/spec/agent-connector.md#the-skill)
const SKILL = [
  ENTRY,
  ...REFERENCES.map((name) => readFileSync(join(SKILL_DIR, name), 'utf8')),
].join('\n')
const DOMAINS: GuideDomain[] = [
  'docs',
  'sheets',
  'slides',
  'design',
  'text',
  'music',
  'svg',
  'audio',
  'subtitles',
  'image',
  'pdf',
]

/** A word shaped like a tool name (as in mcp-wording.test.ts). */
const TOOLISH =
  /\b(?:docs|sheets?|slides|design|text|music|model3d|svg|audio|subtitles|deck|create|pdf|live|template|style|apply|write|read|get|generate|regenerate|execute|insert|replace|web|tab)_[a-z_]+\b/g

/** The Sheets assistant's tool names, read from its source (its module needs the app's window types). */
function sheetsAppTools(): string[] {
  const source = readFileSync(join(REPO, 'apps/sheets/src/renderer/ai/tools.ts'), 'utf8')
  const list = source.slice(source.indexOf('export const WORKBOOK_TOOLS'))
  return [...list.matchAll(/^ {4}name: '([a-z_]+)'/gm)].map((m) => m[1]!)
}

/** The live tab tools the web app's control surface offers (apps/web/src/control.ts). */
function controlTools(): string[] {
  const source = readFileSync(join(REPO, 'apps/web/src/control.ts'), 'utf8')
  return [...source.matchAll(/'((?:tab|app|document|file)_[a-z_]+)'/g)].map((m) => m[1]!)
}

async function mcpToolNames(): Promise<string[]> {
  const ctx = createContext({
    cwd: tempDir(),
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
  })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
  const names = (await client.listTools()).tools.map((t) => t.name)
  await client.close()
  disposeContext(ctx)
  return names
}

/** The error reasons the CLI can answer with (the ErrorReason union in result.ts). */
function errorReasons(): Set<string> {
  return new Set(Object.keys(EXIT_CODES))
}

/** Every .ts source under these folders, concatenated: where a warning code must be written. */
function sources(dirs: string[]): string {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === 'tests' || name === 'dist') continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.(ts|mjs|js)$/.test(name)) out.push(readFileSync(path, 'utf8'))
    }
  }
  for (const d of dirs) walk(d)
  return out.join('\n')
}

/** The src folder of every package and app: the CLI runs their code. */
function srcDirs(): string[] {
  return ['packages', 'apps'].flatMap((top) =>
    readdirSync(join(REPO, top))
      .map((name) => join(REPO, top, name, 'src'))
      .filter((dir) => {
        try {
          return statSync(dir).isDirectory()
        } catch {
          return false
        }
      }),
  )
}

/** A markdown section's text, from its heading to the next one of the same level. */
function section(title: string): string {
  const start = SKILL.indexOf(`## ${title}`)
  expect(start, `SKILL.md has no "${title}" section`).toBeGreaterThanOrEqual(0)
  const end = SKILL.indexOf('\n## ', start + 3)
  return SKILL.slice(start, end < 0 ? undefined : end)
}

describe('the skill', () => {
  it('the entry file stays under 10 KB and every reference file it names exists', () => {
    expect(Buffer.byteLength(ENTRY)).toBeLessThan(10 * 1024)
    const linked = new Set(
      [...ENTRY.matchAll(/\]\(([^)#\s]+\.md)\)/g)]
        .map((m) => m[1]!)
        .filter((f) => !f.includes('/')),
    )
    for (const file of linked) expect(existsSync(join(SKILL_DIR, file)), file).toBe(true)
    // and no reference file is left without a link to it
    expect([...linked].sort()).toEqual(REFERENCES.filter((f) => f.endsWith('.md')))
  })

  it('the skill names only commands, ops, MCP tools and error codes that exist', async () => {
    const problems: string[] = []
    const registry = defaultRegistry()

    // commands, and the subcommand word after them when the usage line has it
    for (const [, name, sub] of SKILL.matchAll(
      /`gladoffice ([a-z][a-z0-9-]*)(?: ([a-z][a-z-]*)(?=[\s`|\\]))?/g,
    )) {
      if (name === 'help') continue
      const def = registry.get(name!)
      if (!def) {
        problems.push(`no command: gladoffice ${name}`)
        continue
      }
      if (sub && !new RegExp(`(^|[\\s|<\\[])${sub}([\\s|>\\]]|$)`).test(def.usage))
        problems.push(`gladoffice ${name}: no subcommand or argument ${sub} in "${def.usage}"`)
    }

    // tools and ops
    const tools = new Set(await mcpToolNames())
    const ops = new Set<string>()
    for (const domain of DOMAINS) for (const e of (await loadCatalog(domain)).ops) ops.add(e.op)
    const app = new Set([
      ...IN_APP_TOOLS,
      ...DOCS_APP_TOOLS.map((t) => t.name),
      ...sheetsAppTools(),
      ...textTools().map((t) => t.tool.name),
      ...musicTools().map((t) => t.tool.name),
      ...audioTools().map((t) => t.tool.name),
      ...subtitleTools().map((t) => t.tool.name),
      ...Object.values(artboardTools())
        .flat()
        .map((t) => t.tool.name),
      ...controlTools(),
      // the MCP server mirrors the tab's tools as live_<tool> after live_connect
      ...controlTools().map((t) => `live_${t}`),
    ])
    // error and finding codes are tool-shaped too: they are checked below
    const reasons = errorReasons()
    const code = sources(srcDirs())
    const literal = (w: string) => code.includes(`'${w}'`) || code.includes(`"${w}"`)
    for (const [word] of SKILL.matchAll(TOOLISH))
      if (
        !tools.has(word) &&
        !ops.has(word) &&
        !app.has(word) &&
        !reasons.has(word) &&
        !literal(word) &&
        // `svg_asset_*` names a group of tools
        !(word.endsWith('_') && [...tools].some((tool) => tool.startsWith(word)))
      )
        problems.push(`no tool, op or code: ${word}`)
    for (const [, op] of SKILL.matchAll(/"op"\s*:\s*"([A-Za-z_]{2,})"/g))
      if (!ops.has(op!)) problems.push(`no op: ${op}`)

    // error codes: the error list (`- \`code\`, \`code\` (exit n): next step`), both ways
    // (result.ts: every reason is documented)
    const table = section('When a command fails')
    const named = new Set(
      [...table.matchAll(/^- ((?:`[a-z_]+`(?:, )?)+) \(exit \d\):/gm)].flatMap((m) =>
        [...m[1]!.matchAll(/`([a-z_]+)`/g)].map((x) => x[1]!),
      ),
    )
    for (const code of named) if (!reasons.has(code)) problems.push(`no error code: ${code}`)
    for (const code of reasons)
      if (!named.has(code)) problems.push(`error code ${code} is not in the skill's error list`)

    // warning codes: each is written somewhere in the CLI or the engines it runs
    const warningLine =
      /A successful result may still carry `warnings\[\]`[^\n]*/.exec(table)?.[0] ?? ''
    for (const [, w] of warningLine.matchAll(/`([a-z]+_[a-z_]+)`/g))
      if (!literal(w!)) problems.push(`no warning code: ${w}`)

    expect(problems).toEqual([])
  }, 120_000)

  it('the skill names no part a release switch turns off', () => {
    // 3D is off in Alpha: no 3D guide, resource or model3d command but the library search, which
    // works in every build (scene3d.md, Feature switch)
    expect(SKILL).not.toMatch(/model3d (?!search\b)|guide 3d|guide\("3d"|guide\/3d|\|3d\||\.glb/)
  })

  it('the skill tells the agent to run setup and what to do with file_open_in_app', () => {
    const open = section('Working in the open app')
    expect(open).toContain('gladoffice setup')
    expect(open).not.toMatch(/`gladoffice mcp install` registers the browser/)
    expect(open).toContain('file_open_in_app')
    expect(open).toContain('open_in_app_unsaved')
    expect(open).toMatch(/live_status|gladoffice live status/)
    expect(section('When a command fails')).toContain('`file_open_in_app`')
  })
})
