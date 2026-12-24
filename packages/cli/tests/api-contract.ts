// SPDX-License-Identifier: Apache-2.0
/**
 * The public API as data (docs/spec/agent-connector.md, Contract snapshot): the MCP tools and
 * their parameters, what each feature switch and library adds, the resources, every op with
 * its aliases and fields, the error codes with their exit codes, the warning and issue codes
 * and the CLI's commands and flags. No descriptions, so wording edits change nothing.
 * api-contract.test.ts compares it with packages/cli/api/contract.json.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { FEATURE_3D, FEATURE_BETA_FORMATS, FEATURE_SVG } from '@gladoffice/platform/features'
import { OP_DOCS } from '@gladoffice/pptx-ops/op-docs'
import {
  APP_PAGE_ROLES,
  DECK_PAGE_ROLES,
  ELEMENT_ROLES,
  SECTION_KINDS,
  SITE_PAGE_ROLES,
} from '@gladoffice/artboard/roles'
import { API_VERSION, type Libraries } from '../src/api-version'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import { imageOpCatalog } from '../src/formats/image'
import { slidesOpFields } from '../src/formats/pptx-fields'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { unitOf, type GuideDomain, type JsonSchema, type OpCatalog } from '../src/op-catalog'
import { EXIT_CODES } from '../src/result'
import { ISSUE_CODE_LISTS, WARNING_CODE_LISTS } from './code-lists'
import { tempDir } from './helpers'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

interface Switches {
  with3d: boolean
  withSvg: boolean
  withBetaFormats: boolean
  libraries: Libraries
  http?: boolean
}

/** The Alpha build as it ships, with every library installed. */
const BASE: Switches = {
  with3d: FEATURE_3D,
  withSvg: FEATURE_SVG,
  withBetaFormats: FEATURE_BETA_FORMATS,
  libraries: { templates: true, pictures: true, music: true, styles: true, svgAssets: true },
}

/** A schema's typing: type, enum, bounds and items, recursively; no descriptions or defaults. */
function typing(schema: JsonSchema | undefined): Json {
  if (!schema || typeof schema !== 'object') return null
  const out: { [key: string]: Json } = {}
  for (const key of ['type', 'enum', 'const', 'minimum', 'maximum', 'minItems', 'maxItems'])
    if (schema[key] !== undefined) out[key] = schema[key] as Json
  const variants = schema.anyOf ?? schema.oneOf
  if (variants) out.anyOf = variants.map(typing)
  if (schema.items) out.items = typing(schema.items)
  if (schema.properties) out.properties = fields(schema)
  return out
}

/** Each property of an object schema: its typing, and `required` when it is. */
function fields(schema: JsonSchema): { [key: string]: Json } {
  const required = new Set(schema.required ?? [])
  return Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([key, value]) => [
      key,
      { ...(typing(value) as object), ...(required.has(key) ? { required: true } : {}) },
    ]),
  )
}

async function mcp(s: Switches) {
  const ctx = createContext({
    cwd: tempDir(),
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
    ...(s.http ? { mode: 'http' as const, baseUrl: 'http://127.0.0.1:0' } : {}),
  })
  const server = await createMcpServer(ctx, s)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'api-contract', version: '0' })
  await client.connect(b)
  try {
    const { tools } = await client.listTools()
    const { resources } = await client.listResources()
    return {
      tools: Object.fromEntries(
        tools.map((t) => [
          t.name,
          {
            annotations: (t.annotations ?? {}) as Json,
            params: fields(t.inputSchema as JsonSchema),
          },
        ]),
      ) as { [name: string]: { annotations: Json; params: { [key: string]: Json } } },
      resources: resources.map((r) => ({ uri: r.uri, mimeType: r.mimeType ?? null })),
    }
  } finally {
    await client.close()
    disposeContext(ctx)
  }
}

const names = async (s: Switches) => Object.keys((await mcp(s)).tools)
/** the tools in one list and not the other, both ways */
const difference = (a: string[], b: string[]) =>
  [...a.filter((n) => !b.includes(n)), ...b.filter((n) => !a.includes(n))].sort()

/** The domains of the build: 3D only with its switch. */
const DOMAINS: GuideDomain[] = [
  'slides',
  'docs',
  'sheets',
  'design',
  'text',
  'music',
  'svg',
  'audio',
  'subtitles',
  'image',
  'pdf',
  ...(FEATURE_3D ? (['3d'] as GuideDomain[]) : []),
]

/** Each op: group, aliases, field aliases, what it needs, and its fields. */
function opsOf(catalog: OpCatalog): { [op: string]: Json } {
  const slides = catalog.domain === 'slides' ? slidesOpFields(OP_DOCS) : undefined
  return Object.fromEntries(
    catalog.ops.map((e) => {
      const own: { [field: string]: Json } = e.schema
        ? Object.fromEntries(
            Object.entries(fields(e.schema)).flatMap(([key, value]) => {
              if (key === 'op') return []
              const description = e.schema!.properties?.[key]?.description
              const unit = typeof description === 'string' ? unitOf(description) : undefined
              return [[key, unit ? { ...(value as object), unit } : value]]
            }),
          )
        : Object.fromEntries(
            (
              slides?.get(e.op) ?? [
                ...(e.target && e.target !== 'none' ? ['target'] : []),
                ...(e.keys ?? []),
              ]
            ).map((key) => [key, {}]),
          )
      return [
        e.op,
        {
          group: e.group,
          ...(e.aliases?.length ? { aliases: e.aliases } : {}),
          ...(e.fieldAliases ? { field_aliases: e.fieldAliases } : {}),
          ...(e.available === false ? { needs: 'app' } : {}),
          fields: own,
        },
      ]
    }),
  )
}

/** Keys sorted at every level, so equal contracts are equal text. */
function sorted(value: Json): Json {
  if (Array.isArray(value)) return value.map(sorted)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sorted(value[k]!)]),
    )
  return value
}

export async function buildContract(): Promise<Json> {
  const base = await mcp(BASE)
  const baseNames = Object.keys(base.tools)
  const toggled = async (patch: Partial<Switches>) =>
    difference(baseNames, await names({ ...BASE, ...patch }))
  const tools_by_feature = {
    '3d': await toggled({ with3d: !BASE.with3d }),
    svg: await toggled({ withSvg: !BASE.withSvg }),
    beta_formats: await toggled({ withBetaFormats: !BASE.withBetaFormats }),
  }
  const tools_by_library: { [library: string]: Json } = {}
  for (const library of Object.keys(BASE.libraries) as (keyof Libraries)[])
    tools_by_library[library] = await toggled({
      libraries: { ...BASE.libraries, [library]: false },
    })
  // over HTTP: the parameters that differ from stdio, per tool
  const http = await mcp({ ...BASE, http: true })
  const http_deltas: { [tool: string]: Json } = {}
  for (const name of new Set([...baseNames, ...Object.keys(http.tools)])) {
    const local = JSON.stringify(sorted(base.tools[name]?.params ?? null))
    const remote = JSON.stringify(sorted(http.tools[name]?.params ?? null))
    if (local !== remote) http_deltas[name] = http.tools[name]?.params ?? null
  }

  const ops: { [domain: string]: Json } = {}
  for (const domain of DOMAINS)
    // with the image library, as a checkout has it
    ops[domain] = opsOf(domain === 'image' ? await imageOpCatalog(true) : await loadCatalog(domain))

  const registry = defaultRegistry(BASE.with3d, BASE.withSvg, BASE.withBetaFormats)
  const cli = Object.fromEntries(
    registry.list().map((def) => [
      def.name,
      {
        usage: def.usage,
        options: Object.fromEntries(
          (def.options ?? []).map((o) => [o.name, o.value ? 'value' : 'switch']),
        ),
      },
    ]),
  )
  const codes = (lists: Record<string, readonly string[]>) =>
    [...new Set(Object.values(lists).flat())].sort()

  return sorted({
    api: API_VERSION,
    tools: base.tools,
    tools_by_feature,
    tools_by_library,
    http_deltas,
    resources: [...base.resources].sort((a, b) => a.uri.localeCompare(b.uri)),
    ops,
    errors: EXIT_CODES,
    warning_codes: codes(WARNING_CODE_LISTS),
    issue_codes: codes(ISSUE_CODE_LISTS),
    cli,
    // the id catalogues a document refers to (docs/spec/template-semantics.md, Roles)
    catalogues: {
      element_roles: [...ELEMENT_ROLES],
      section_kinds: [...SECTION_KINDS],
      page_roles: {
        deck: [...DECK_PAGE_ROLES],
        site: [...SITE_PAGE_ROLES],
        app: [...APP_PAGE_ROLES],
      },
    },
  } as unknown as Json)
}
