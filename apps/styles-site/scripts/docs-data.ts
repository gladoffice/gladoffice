// SPDX-License-Identifier: Apache-2.0
// Gathers what the developer docs read into .cache/docs.json (docs/spec/docs-site.md, Sources):
// the format descriptions, the changelog and the AI guide as the repository holds them, the
// formats' versions from the code, the API contract (packages/cli/api/contract.json), and
// what the command line itself prints: its commands' help, its MCP tools (over stdio, the way
// a client lists them) and each editor's op catalogue (`gladoffice guide <domain> --json`).
// Nothing is written by hand a second time. Run with Bun, by scripts/build-docs.mjs.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildVersion } from '@gladoffice/web/config/build-version'
import { OG_IMAGE, sectionChrome } from '@gladoffice/web/config/site-pages'
import { zipSync, type Zippable } from 'fflate'
import type { Strings } from '../src/i18n/types'
import { DICTIONARIES, docsStrings } from '../src/docs/i18n/strings'
import { docsPages, mediaTypes, samples } from '../src/docs/lib/model'
import { isDelivered, type Translations } from '../src/docs/lib/translations'
import {
  DEVELOPER_SOURCES,
  FORMAT_SOURCES,
  parseHelp,
  typeOf,
  type CliCommand,
  type ContractParam,
  type DocsData,
  type McpTool,
  type OpDomain,
} from '../src/docs/lib/data'
import { CACHE, REPO, SITE_ROOT } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'

const read = (path: string) => readFileSync(join(REPO, path), 'utf8')
const CLI = join(REPO, 'packages', 'cli', 'bin', 'gladoffice')

/** a command's output; the CLI builds itself from the checkout the first time */
function cli(args: string[]): string {
  const result = spawnSync('node', [CLI, ...args], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error) throw result.error
  return result.stdout
}

/** a `--json` command's result */
const cliJson = (args: string[]) => JSON.parse(cli([...args, '--json'])) as Record<string, unknown>

/** `export const NAME = 6` in an import-free version module */
function constant(path: string, name: string): number {
  const match = new RegExp(`export const ${name} = (\\d+)`).exec(read(path))
  if (!match) throw new Error(`${path} has no ${name}`)
  return Number(match[1])
}

/** The commands from `gladoffice --help`, each with its own `--help` parsed. */
function commands(): CliCommand[] {
  const top = cli(['--help'])
  const list = top.slice(
    top.indexOf('Commands:') + 'Commands:'.length,
    top.indexOf('Global options:'),
  )
  return list
    .split('\n')
    .map((line) => /^ {2}([a-z][\w-]*)\s{2,}(.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => !!m)
    .map(([, name]) => parseHelp(name!, cli([name!, '--help'])))
}

/** A JSON-RPC session with `gladoffice mcp` on stdio: initialize, then tools/list. */
function mcpTools(): Promise<
  { name: string; description: string; inputSchema: Record<string, unknown> }[]
> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [CLI, 'mcp'], { cwd: REPO, stdio: ['pipe', 'pipe', 'inherit'] })
    const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`)
    let buffer = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('gladoffice mcp did not answer tools/list'))
    }, 120_000)
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      let end: number
      while ((end = buffer.indexOf('\n')) >= 0) {
        const message = JSON.parse(buffer.slice(0, end)) as {
          id?: number
          result?: { tools: never[] }
        }
        buffer = buffer.slice(end + 1)
        if (message.id === 1) {
          send({ jsonrpc: '2.0', method: 'notifications/initialized' })
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
        } else if (message.id === 2) {
          clearTimeout(timer)
          child.kill()
          resolve(message.result!.tools)
        }
      }
    })
    child.on('error', reject)
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'gladoffice-docs', version: '1' },
      },
    })
  })
}

type Contract = {
  api: number
  tools: Record<
    string,
    { annotations?: { readOnlyHint?: boolean }; params: Record<string, ContractParam> }
  >
  errors: Record<string, { exit_code: number }>
  ops: Record<string, unknown>
}

/** The MCP tools: parameters and annotations from the contract, words from the server. */
async function tools(contract: Contract): Promise<McpTool[]> {
  const listed = new Map((await mcpTools()).map((t) => [t.name, t]))
  return Object.entries(contract.tools).map(([name, tool]) => {
    const live = listed.get(name)
    const properties = (live?.inputSchema?.properties ?? {}) as Record<
      string,
      { description?: string }
    >
    return {
      name,
      description: live?.description ?? '',
      readOnly: tool.annotations?.readOnlyHint === true,
      params: Object.entries(tool.params).map(([key, param]) => ({
        name: key,
        type: typeOf(param),
        required: param.required === true,
        description: properties[key]?.description ?? '',
      })),
    }
  })
}

/** Each editor's op catalogue, as `gladoffice guide <domain> --json` prints it. */
function opDomains(contract: Contract): OpDomain[] {
  return Object.keys(contract.ops)
    .sort()
    .map((domain) => {
      const detail = cliJson(['guide', domain]).detail as {
        groups: { name: string; summary: string; ops: string[] }[]
        ops: { op: string; group: string; signature: string; note?: string; examples?: string[] }[]
      }
      return {
        domain,
        groups: detail.groups.map((g) => ({ name: g.name, summary: g.summary })),
        ops: detail.ops.map((o) => ({
          op: o.op,
          group: o.group,
          signature: o.signature,
          note: o.note ?? '',
          examples: o.examples ?? [],
        })),
      }
    })
}

/** a guide topic's text, as `gladoffice guide <args>` prints it */
const guideText = (...args: string[]) => String(cliJson(['guide', ...args]).summary ?? '')

const contract = JSON.parse(read('packages/cli/api/contract.json')) as Contract
const sources: Omit<DocsData, 'chrome' | 'og'> = {
  readme: read('docs/format/README.md'),
  changelog: read('docs/format/CHANGELOG.md'),
  developers: Object.fromEntries(
    Object.entries(DEVELOPER_SOURCES).map(([id, path]) => [id, read(path)]),
  ),
  formats: FORMAT_SOURCES.map((f) => ({
    id: f.id,
    markdown: read(f.markdown),
    version: { major: constant(f.version, f.major), minor: constant(f.version, f.minor) },
  })),
  cli: {
    version: cli(['--version']).trim(),
    readme: read('packages/cli/README.md'),
    commands: commands(),
  },
  mcp: {
    api: contract.api,
    tools: await tools(contract),
    errors: Object.entries(contract.errors).map(([code, e]) => ({ code, exitCode: e.exit_code })),
  },
  ops: opDomains(contract),
  guide: {
    agents: read('apps/web/public/agents.md'),
    design: guideText('design', 'design'),
    check: guideText('design', 'check'),
  },
}

// the published languages (lib/translations.ts): the top bar's language menu lists only them
const og = { width: OG_IMAGE.width, height: OG_IMAGE.height, alt: OG_IMAGE.alt }
const pages = docsPages({ ...sources, og, chrome: { theme: '', script: '', bars: {} } })
const translations: Translations = {}
const contentDir = join(SITE_ROOT, 'src', 'docs', 'content')
if (existsSync(contentDir))
  for (const lang of readdirSync(contentDir))
    for (const file of readdirSync(join(contentDir, lang)).filter((f) => f.endsWith('.json')))
      (translations[lang] ??= {})[file.slice(0, -5)] = JSON.parse(
        readFileSync(join(contentDir, lang, file), 'utf8'),
      ) as Record<string, string>
const published = SITE_LANGS.filter((lang) =>
  isDelivered(pages, lang, translations, DICTIONARIES[lang]),
)

const dictionaries = Object.fromEntries(
  await Promise.all(
    SITE_LANGS.map(
      async (lang) =>
        [lang, ((await import(`../src/i18n/${lang}.ts`)) as { default: Strings }).default] as const,
    ),
  ),
)
const chrome = await sectionChrome({
  section: 'docs',
  version: buildVersion(REPO),
  langs: published,
  labels: (lang) => {
    const s = dictionaries[lang as keyof typeof dictionaries]!
    return {
      navAbout: s.navAbout,
      navPrivacy: s.navPrivacy,
      navLicenses: s.licences,
      navStyles: s.navStyles,
      navHelp: s.navHelp,
      navDocs: s.navDocs,
      openApp: s.openGladOffice,
      opensInNewTab: s.newTab,
    }
  },
  sectionName: (lang) => docsStrings(lang).sectionName,
})
/** the scripts' code, which the pages inline themselves (the CSP allows each by its hash) */
const code = (html: string) => html.replace(/^<script>\n?|\n?<\/script>$/g, '')

const data: DocsData = {
  chrome: { ...chrome, theme: code(chrome.theme), script: code(chrome.script) },
  og,
  ...sources,
}
mkdirSync(CACHE, { recursive: true })
writeFileSync(join(CACHE, 'docs.json'), JSON.stringify(data))

// the sample files (Samples): each format's minimal example as a file, a ZIP package for the
// formats that are one (its `mimetype` first and stored), and the fixtures as they are
const SAMPLES = join(CACHE, 'docs-samples')
rmSync(SAMPLES, { recursive: true, force: true })
mkdirSync(SAMPLES, { recursive: true })
const types = mediaTypes(data.readme)
for (const sample of samples(data)) {
  const out = join(SAMPLES, sample.file)
  if (sample.source) writeFileSync(out, readFileSync(join(REPO, sample.source)))
  else if (sample.format === 'gladmusic' || sample.format === 'gladsound')
    writeFileSync(out, sample.entries![0]!.text)
  else {
    const encode = (text: string) => new TextEncoder().encode(text)
    const zip: Zippable = { mimetype: [encode(types[sample.format]!), { level: 0 }] }
    for (const entry of sample.entries!) zip[entry.path] = [encode(entry.text), { level: 6 }]
    writeFileSync(out, zipSync(zip, { mtime: new Date('1980-01-02T00:00:00Z') }))
  }
}
console.log(
  `docs data: ${data.formats.length} formats, ${data.cli.commands.length} commands, ${data.mcp.tools.length} MCP tools, ${data.ops.length} op catalogues, ${samples(data).length} samples; languages: ${published.join(', ')}`,
)
