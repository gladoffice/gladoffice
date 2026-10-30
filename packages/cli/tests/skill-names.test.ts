// SPDX-License-Identifier: Apache-2.0
// The skill names only what exists (docs/spec/agent-connector.md#the-skill): the reverse of
// help-sync.test.ts, which checks that every command appears in the skill. Follows the
// vocabulary of mcp-wording.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { textTools } from '../../../apps/code/src/agent/tools'
import { musicTools } from '../../../apps/music/src/agent/surface'
import { artboardTools } from '../../artboard/src/agent/tools'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import type { GuideDomain } from '../src/op-catalog'
import { IN_APP_TOOLS } from '../src/surface'
import { tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const SKILL = readFileSync(join(REPO, 'skills/gladoffice/SKILL.md'), 'utf8')
const DOMAINS: GuideDomain[] = ['docs', 'sheets', 'slides', 'design', 'text', 'music']

/**
 * Codes of the open-file rule (docs/spec/agent-connector.md#open-files) the skill already
 * teaches while that rule is being built on its own branch. Each must not exist yet: once
 * it does, this test fails until it is taken off the list.
 */
const AWAITING_OPEN_FILE_RULE = new Set(['file_open_in_app', 'open_in_app_unsaved'])

/** A word shaped like a tool name (as in mcp-wording.test.ts). */
const TOOLISH =
  /\b(?:docs|sheets?|slides|design|text|music|deck|create|pdf|live|template|style|apply|write|read|get|generate|regenerate|execute|insert|replace|web|tab)_[a-z_]+\b/g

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
  const source = readFileSync(resolve(__dirname, '../src/result.ts'), 'utf8')
  const union = /export type ErrorReason =([\s\S]*?)\n\n/.exec(source)![1]!
  return new Set([...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!))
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
  it('the skill names only commands, ops, MCP tools and error codes that exist', async () => {
    const problems: string[] = []
    const registry = defaultRegistry()

    // commands, and the subcommand word after them when the usage line has it
    for (const [, name, sub] of SKILL.matchAll(
      /`gladoffice ([a-z][a-z-]*)(?: ([a-z][a-z-]*)(?=[\s`|\\]))?/g,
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
        !AWAITING_OPEN_FILE_RULE.has(word)
      )
        problems.push(`no tool, op or code: ${word}`)
    for (const [, op] of SKILL.matchAll(/"op"\s*:\s*"([A-Za-z_]{2,})"/g))
      if (!ops.has(op!)) problems.push(`no op: ${op}`)

    // error codes: the error table, both ways (result.ts: every reason is documented)
    const table = section('When a command fails')
    const named = new Set(
      [...table.matchAll(/^\| ([^|]+)\|/gm)]
        .slice(1)
        .flatMap((m) => [...m[1]!.matchAll(/`([a-z_]+)`/g)].map((x) => x[1]!)),
    )
    for (const code of named)
      if (!reasons.has(code) && !AWAITING_OPEN_FILE_RULE.has(code))
        problems.push(`no error code: ${code}`)
    for (const code of reasons)
      if (!named.has(code) && code !== 'invalid_usage')
        problems.push(`error code ${code} is not in the skill's error table`)

    // warning codes: each is written somewhere in the CLI or the engines it runs
    const warningLine =
      /A successful result may still carry `warnings\[\]`[^\n]*/.exec(table)?.[0] ?? ''
    for (const [, w] of warningLine.matchAll(/`([a-z]+_[a-z_]+)`/g))
      if (!literal(w!) && !AWAITING_OPEN_FILE_RULE.has(w!)) problems.push(`no warning code: ${w}`)

    expect(problems).toEqual([])
  }, 120_000)

  it('the skill tells the agent to run setup and what to do with file_open_in_app', () => {
    const open = section('Working in the open app')
    expect(open).toContain('gladoffice setup')
    expect(open).not.toMatch(/`gladoffice mcp install` registers the browser/)
    expect(open).toContain('file_open_in_app')
    expect(open).toContain('open_in_app_unsaved')
    expect(open).toMatch(/live_pages|gladoffice live status/)
    expect(section('When a command fails')).toContain('`file_open_in_app`')
  })

  it('the codes awaiting the open-file rule do not exist yet', () => {
    const reasons = errorReasons()
    const code = sources([resolve(__dirname, '../src')])
    for (const c of AWAITING_OPEN_FILE_RULE)
      expect(
        reasons.has(c) || code.includes(`'${c}'`),
        `${c} exists now: take it off AWAITING_OPEN_FILE_RULE`,
      ).toBe(false)
  })
})
