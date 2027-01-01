// SPDX-License-Identifier: Apache-2.0
// What the developer docs read (docs/spec/docs-site.md, Sources): the shape of
// .cache/docs.json, which scripts/docs-data.ts gathers, and the pure helpers it uses. No
// page text is written here: every word comes from the repository's own sources.
import type { OwnFormat } from './links'

/** where each own format's description and version live (the version modules have no imports) */
export const FORMAT_SOURCES: {
  id: OwnFormat
  markdown: string
  version: string
  major: string
  minor: string
}[] = [
  {
    id: 'glad',
    markdown: 'docs/format/glad.md',
    version: 'packages/artboard/src/export/glad-version.ts',
    major: 'GLAD_SCHEMA_VERSION',
    minor: 'GLAD_MINOR',
  },
  {
    id: 'gladdoc',
    markdown: 'docs/format/gladdoc.md',
    version: 'packages/gladdoc/src/fields.ts',
    major: 'GLADDOC_SCHEMA',
    minor: 'GLADDOC_MINOR',
  },
  {
    id: 'gladsheet',
    markdown: 'docs/format/gladsheet.md',
    version: 'packages/gladsheet/src/fields.ts',
    major: 'GLADSHEET_SCHEMA',
    minor: 'GLADSHEET_MINOR',
  },
  {
    id: 'gladmusic',
    markdown: 'docs/format/gladmusic.md',
    version: 'packages/music-core/src/file-version.ts',
    major: 'FILE_SCHEMA',
    minor: 'FILE_MINOR',
  },
  {
    id: 'gladsound',
    markdown: 'docs/format/gladsound.md',
    version: 'packages/music-core/src/sfx/sound-fields.ts',
    major: 'GLADSOUND_SCHEMA',
    minor: 'GLADSOUND_MINOR',
  },
]

/** the pages for developers beside the formats, the command line and the AI, in the contents' order */
export const DEVELOPER_SOURCES: Record<string, string> = {
  'extension-bridge': 'docs/developers/extension-bridge.md',
  'open-in-gladoffice': 'docs/developers/open-in-gladoffice.md',
  'exported-sites': 'docs/developers/exported-sites.md',
  'npm-packages': 'docs/developers/npm-packages.md',
  architecture: 'docs/developers/architecture.md',
  contributing: 'docs/developers/contributing.md',
  security: 'SECURITY.md',
  assets: 'docs/developers/assets.md',
}

export interface CliCommand {
  name: string
  /** the usage's alternatives, each a whole command line */
  usage: string[]
  description: string
  /** the indented `name: text` lines of a description (`live status: …`) */
  items: { term: string; text: string }[]
  options: { flag: string; text: string }[]
}

export interface McpTool {
  name: string
  description: string
  readOnly: boolean
  params: { name: string; type: string; required: boolean; description: string }[]
}

export interface OpDomain {
  domain: string
  groups: { name: string; summary: string }[]
  ops: { op: string; group: string; signature: string; note: string; examples: string[] }[]
}

export interface DocsData {
  chrome: {
    theme: string
    script: string
    bars: Record<string, { topbar: string; hub: string; hint: string; footer: string }>
  }
  /** the main site's share picture (site-page-html.ts OG_IMAGE) */
  og: { width: number; height: number; alt: string }
  readme: string
  changelog: string
  /** the text of each `DEVELOPER_SOURCES` page, by its id */
  developers: Record<string, string>
  formats: { id: OwnFormat; markdown: string; version: { major: number; minor: number } }[]
  cli: { version: string; readme: string; commands: CliCommand[] }
  mcp: { api: number; tools: McpTool[]; errors: { code: string; exitCode: number }[] }
  ops: OpDomain[]
  guide: { agents: string; design: string; check: string }
}

/**
 * A command's `--help`: the usage (its alternatives), the description (a paragraph, then the
 * indented `name: text` lines as items) and the options.
 */
export function parseHelp(name: string, text: string): CliCommand {
  const blocks = text.trim().split(/\n\s*\n/)
  const usage = blocks
    .filter((b) => b.startsWith('Usage: '))
    .join(' ')
    .replace(/^Usage: /, '')
    .split(/ \| (?=[a-z])/)
    .map((u) => (u.startsWith('gladoffice ') ? u : `gladoffice ${u}`))
  const description: string[] = []
  const items: { term: string; text: string }[] = []
  const options: { flag: string; text: string }[] = []
  for (const block of blocks) {
    if (block.startsWith('Usage: ')) continue
    const lines = block.split('\n')
    if (lines[0] === 'Options:') {
      for (const line of lines.slice(1)) {
        const m = /^ {2}(\S.*?)\s{2,}(\S.*)$/.exec(line)
        if (m) options.push({ flag: m[1]!, text: m[2]! })
        else if (options.length && line.trim()) options.at(-1)!.text += ` ${line.trim()}`
      }
      continue
    }
    for (const line of lines) {
      const item = /^ {2}(.+?): (.+)$/.exec(line)
      if (item) items.push({ term: item[1]!, text: item[2]! })
      else if (line.trim()) description.push(line.trim())
    }
  }
  return { name, usage, description: description.join(' '), items, options }
}

/** a parameter as the API contract types it */
export interface ContractParam {
  type?: string
  required?: boolean
  enum?: unknown[]
  minimum?: number
  maximum?: number
  items?: ContractParam
  anyOf?: ContractParam[]
}

/** a parameter's type as one short line: `string`, `integer 1..100`, `"a" | "b"` */
export function typeOf(param: ContractParam | undefined): string {
  if (!param) return ''
  if (param.enum) return param.enum.map((v) => JSON.stringify(v)).join(' | ')
  if (param.anyOf) return param.anyOf.map(typeOf).join(' | ')
  if (param.type === 'array') return `array of ${typeOf(param.items) || 'any'}`
  const max = param.maximum !== undefined && param.maximum < 1e15 ? param.maximum : undefined
  const range =
    param.minimum !== undefined || max !== undefined ? ` ${param.minimum ?? ''}..${max ?? ''}` : ''
  return `${param.type ?? 'any'}${range}`
}
