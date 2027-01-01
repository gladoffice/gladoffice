// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { PICTURE_TYPES } from '@gladoffice/templates/picture-records'
import { DECK_TOOLS } from '../src/mcp/deck'
import { loadCatalog } from '../src/commands/guide-run'
import type { GuideDomain } from '../src/op-catalog'
import { forbiddenConstructs } from '../src/mcp/op-schemas'
import { createContext, disposeContext, runJson, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { DESIGN_GUIDE } from '@gladoffice/artboard/agent/design-guide'
import {
  VIDEO_MOTION_GUIDE,
  VIDEO_RECIPES_GUIDE,
} from '@gladoffice/artboard/agent/video-motion-guide'
import { keyframesGuide } from '@gladoffice/artboard/agent/keyframes-guide'
import { EFFECTS_TOPIC } from '@gladoffice/artboard/agent/motion-catalog'
import { FLY_THROUGH_GUIDE } from '@gladoffice/artboard/agent/fly-through-ops'
import { VIDEO_EXPLAINER_GUIDE } from '@gladoffice/artboard/agent/video-explainer-guide'
import { DESIGN_RULES, DIRECTIONS } from '@gladoffice/artboard/agent/design-rules'
import {
  buildArgv,
  resolveTool,
  resolveTools,
  stripVerbPrefix,
  toolShape,
  TOOLS,
} from '../src/mcp/tools'
import { tempDir, writeMinimalPdf } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

const registry = defaultRegistry()

describe('mcp tool table', () => {
  it('names every command option it exposes and builds a schema for each tool', () => {
    const tools = resolveTools(defaultRegistry(true, true, true), true, true, true)
    expect(tools.length).toBe(TOOLS.length)
    const names = [...tools.map((t) => t.name), ...DECK_TOOLS.map((t) => t.name)]
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]*$/)
    for (const tool of tools) {
      const shape = toolShape(tool)
      for (const p of tool.params) expect(shape[p.key]).toBeDefined()
      for (const p of tool.positionals ?? []) expect(shape[p.key]).toBeDefined()
    }
  })

  it('tool list keeps only the model library search of model3d_* and no 3D guide domain when off', () => {
    const tools = resolveTools(defaultRegistry(false), false)
    // addModel3d takes model:<id> in every build (video.md, 12, Outside agents)
    expect(tools.filter((t) => t.name.startsWith('model3d_')).map((t) => t.name)).toEqual([
      'model3d_library_search',
    ])
    // nor the Beta formats' read tools (tests/beta-formats.test.ts)
    expect(tools.length).toBe(
      TOOLS.filter(
        (t) =>
          (t.command !== 'model3d' || t.name === 'model3d_library_search') &&
          !['paged', 'cad'].includes(t.command),
      ).length,
    )
    // design_pictures' type "3d" (rendered pictures, IMAGES.md §12) is no 3D feature
    const groups = JSON.stringify(PICTURE_TYPES)
    const rest = tools.filter((t) => t.name !== 'model3d_library_search')
    expect(JSON.stringify(rest).replaceAll(groups, '[]')).not.toMatch(/model3d|\b3d\b|\.glb/)
    // the build's switch, off under Vitest
    expect(resolveTools(registry).map((t) => t.name)).toEqual(tools.map((t) => t.name))
    expect(registry.get('model3d')!.usage).toBe('model3d search <query> [--category c] [--limit n]')
  })

  it('tool list includes model3d_* and the 3D guide domain when on', () => {
    const tools = resolveTools(defaultRegistry(true), true)
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'model3d_read',
        'model3d_apply',
        'model3d_check',
        'model3d_library_search',
        'model3d_create',
      ]),
    )
    const guide = tools.find((t) => t.name === 'guide')!
    expect(guide.positionals!.map((p) => p.description).join('\n')).toContain('for 3d: ops')
    expect(defaultRegistry(true).get('model3d')).toBeDefined()
  })

  it('tool list excludes svg_* and the SVG guide domain when SVG is off (svg-editor.md, Feature switch)', () => {
    const off = resolveTools(defaultRegistry(false, false), false, false)
    expect(off.filter((t) => t.name.startsWith('svg_'))).toEqual([])
    const guide = off.find((t) => t.name === 'guide')!
    expect(guide.positionals![0]!.description).not.toMatch(/\bsvg\b/)
    expect(defaultRegistry(false, false).get('svg')).toBeUndefined()
    // on by default
    const on = resolveTools(registry)
    expect(on.map((t) => t.name)).toEqual(
      expect.arrayContaining(['svg_read', 'svg_apply', 'svg_create']),
    )
    expect(on.find((t) => t.name === 'guide')!.positionals![0]!.description).toContain('| svg |')
    expect(registry.get('svg')).toBeDefined()
  })

  it('design_create makes a video only with Video on (video.md, Feature switch)', async () => {
    const { designKinds, KINDS } = await import('../src/commands/design')
    expect(designKinds(false)).not.toContain('video')
    expect(designKinds(true)).toContain('video')
    expect(KINDS).toContain('video')
    const create = resolveTools(registry).find((t) => t.name === 'design_create')!
    expect(JSON.stringify(create)).toContain('video')
  })

  it('rejects a tool that names an option the command does not have', () => {
    expect(() =>
      resolveTool({ name: 'x', command: 'info', description: '', options: ['nope'] }, registry),
    ).toThrow('has no --nope')
  })

  it('drops the verb prefix from option descriptions', () => {
    expect(stripVerbPrefix('read: block index range (default: all)')).toBe(
      'block index range (default: all)',
    )
    expect(stripVerbPrefix('pptx --spec <dir>: the deck outline')).toBe('the deck outline')
    expect(stripVerbPrefix('worksheet (default: the active one)')).toBe(
      'worksheet (default: the active one)',
    )
    expect(stripVerbPrefix('auto | 0.5k | 1k')).toBe('auto | 0.5k | 1k')
  })

  it('turns tool arguments into the command line, with inline JSON and text as files', () => {
    const tools = new Map(resolveTools(registry).map((t) => [t.name, t]))
    const apply = buildArgv(tools.get('docs_apply')!, {
      file: 'a.docx',
      ops: [{ op: 'findReplace', find: 'a', replace: 'b' }],
      dry_run: true,
      force: false,
      author: 'me',
    })
    expect(apply.argv).toEqual(['docs', 'apply', 'a.docx', '--author', 'me', '--dry-run'])
    expect(apply.inline).toEqual([
      { option: 'ops', ext: '.json', text: '[{"op":"findReplace","find":"a","replace":"b"}]' },
    ])

    const docx = buildArgv(tools.get('create_docx')!, { markdown: '# Hi', out: 'x.docx' })
    expect(docx.argv).toEqual(['create', '--type', 'docx', '--out', 'x.docx'])
    expect(docx.inline).toEqual([{ option: 'from', ext: '.md', text: '# Hi' }])

    const render = buildArgv(tools.get('render')!, {
      file: 'd.pdf',
      out: 'shots',
      page: 2,
      scale: 1.5,
    })
    expect(render.argv).toEqual([
      'render',
      'd.pdf',
      '--out',
      'shots',
      '--page',
      '2',
      '--scale',
      '1.5',
    ])
    // rulers only on request, as on the command line (docs/spec/agent-editors.md, Render, Rulers)
    const ruled = buildArgv(tools.get('render')!, { file: 'd.pdf', out: 'shots', rulers: true })
    expect(ruled.argv).toEqual(['render', 'd.pdf', '--out', 'shots', '--rulers'])

    const guide = buildArgv(tools.get('guide')!, { domain: 'slides' })
    expect(guide.argv).toEqual(['guide', '--surface', 'mcp', 'slides'])
    expect(() => buildArgv(tools.get('info')!, {})).toThrow('missing file')
  })

  it('exposes the batch modes on slides_apply as on docs_apply and sheet_apply', () => {
    const tools = new Map(resolveTools(registry).map((t) => [t.name, t]))
    for (const name of ['docs_apply', 'sheet_apply', 'slides_apply']) {
      const keys = tools.get(name)!.params.map((p) => p.key)
      expect(keys).toEqual(expect.arrayContaining(['mode', 'ops_file']))
    }
    const best = buildArgv(tools.get('slides_apply')!, {
      file: 'd.pptx',
      ops: [],
      mode: 'best-effort',
    })
    expect(best.argv).toEqual(['slides', 'apply', 'd.pptx', '--mode', 'best-effort'])
    const fromFile = buildArgv(tools.get('slides_apply')!, { file: 'd.pptx', ops_file: 'ops.json' })
    expect(fromFile.argv).toEqual(['slides', 'apply', 'd.pptx', '--ops', 'ops.json'])
    expect(fromFile.inline).toEqual([])
  })

  it('registers no tool that needs the desktop app', () => {
    const names = TOOLS.map((t) => t.name)
    for (const gone of ['open', 'selection', 'create_pdf', 'slides_render']) {
      expect(names).not.toContain(gone)
    }
  })
})

describe('mcp server with SVG off (svg-editor.md, Feature switch)', () => {
  it('has no SVG instructions, tools or guide resource', async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { withSvg: false })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'svg-off', version: '0' })
    await client.connect(b)
    try {
      const instructions = client.getInstructions() ?? ''
      expect(instructions).not.toMatch(/svg_|\.svg\b/)
      const tools = (await client.listTools()).tools.map((t) => t.name)
      expect(tools.filter((n) => n.startsWith('svg_'))).toEqual([])
      const resources = (await client.listResources()).resources.map((r) => r.uri)
      expect(resources).not.toContain('gladoffice://guide/svg')
      expect(resources).toContain('gladoffice://guide/audio')
      expect(resources).toContain('gladoffice://guide/subtitles')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })
})

describe('mcp server without the libraries (the npm package)', () => {
  it("gives the in-app agent's design rules in the instructions and guide design design returns the full design guide", async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'rules', version: '0' })
    await client.connect(b)
    try {
      const instructions = client.getInstructions() ?? ''
      expect(instructions).toContain(DESIGN_RULES)
      expect(instructions).toContain(DIRECTIONS)
      expect(instructions).toContain('style_prompt')
      // the full design guide is read on demand
      expect(instructions).toContain('guide("design", "design")')
      const guide = await client.callTool({
        name: 'guide',
        arguments: { domain: 'design', topic: 'design' },
      })
      expect((guide.content as { text: string }[])[0]!.text).toBe(DESIGN_GUIDE)
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('the instructions ask for the design review after the design rules', async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'review', version: '0' })
    await client.connect(b)
    try {
      const instructions = client.getInstructions() ?? ''
      const review = instructions.indexOf('Review what you built')
      expect(review).toBeGreaterThan(instructions.indexOf(DESIGN_RULES))
      for (const part of ['grid', 'brief', 'measures', 'section 11', 'Review line'])
        expect(instructions.slice(review)).toContain(part)
      const { tools } = await client.listTools()
      for (const name of ['design_check', 'slides_audit'])
        expect(
          Object.keys(tools.find((t) => t.name === name)!.inputSchema.properties ?? {}),
        ).toContain('brief')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('hides the library tools and says so in the instructions', async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, {
      registry,
      libraries: { templates: false, music: false, pictures: false, svgAssets: false },
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
    try {
      const names = (await client.listTools()).tools.map((t) => t.name)
      for (const hidden of [
        'design_templates',
        'design_pictures',
        'music_library_search',
        'music_library_open',
        'svg_asset_search',
        'svg_asset_insert',
      ])
        expect(names).not.toContain(hidden)
      expect(names).toEqual(
        expect.arrayContaining(['design_apply_template', 'design_write', 'music_create']),
      )
      const instructions = client.getInstructions() ?? ''
      expect(instructions).toContain('no template library')
      expect(instructions).toContain('no music library')
      expect(instructions).toContain('no picture library')
      expect(instructions).not.toContain('music_library_search +')
      expect(instructions).not.toContain('use design_pictures')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })

  it('tells the agent to look for a library picture before leaving a frame empty', async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, {
      registry,
      libraries: { templates: true, music: true, pictures: true },
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
    try {
      expect((await client.listTools()).tools.map((t) => t.name)).toContain('design_pictures')
      const lines = (client.getInstructions() ?? '').split('\n')
      expect(lines.filter((line) => line.includes('use design_pictures'))).toHaveLength(1)
      expect(client.getInstructions()).not.toContain('no picture library')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })
})

describe('mcp server', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, content, text, json: () => JSON.parse(text) }
  }

  it('searches with guide query and opens the returned topic', async () => {
    const result = await call('guide', { query: '水印' })
    expect(result.isError).toBe(false)
    expect(result.text).toContain('guide("pdf", "pdf_watermark_add")')
    const entry = await call('guide', { domain: 'pdf', topic: 'pdf_watermark_add' })
    expect(entry.isError).toBe(false)
    expect(entry.text).toContain('Watermark pages with a text or picture')
  })

  it('lists the command tools and the deck tools with schemas', async () => {
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining([
        'info',
        'docs_read',
        'docs_apply',
        'pdf_read',
        'sheet_apply',
        'render',
        'guide',
        'deck_start',
        'deck_page',
        'deck_build',
        'deck_replace',
      ]),
    )
    expect(names).not.toContain('mcp')
    expect(names).not.toContain('install')
    const render = tools.find((t) => t.name === 'render')!
    // render writes PNGs into out: not read-only (agent-editors.md, Tool and parameter names)
    expect(render.annotations?.readOnlyHint).toBe(false)
    expect(render.inputSchema.required).toEqual(expect.arrayContaining(['file', 'out']))
    const slides = tools.find((t) => t.name === 'slides_apply')!
    const slidesProps = slides.inputSchema.properties as Record<string, { type?: unknown }>
    expect(slidesProps.mode).toMatchObject({ enum: ['strict', 'best-effort'] })
    expect(slidesProps.ops_file?.type).toBe('string')
    const apply = tools.find((t) => t.name === 'docs_apply')!
    const props = apply.inputSchema.properties as Record<
      string,
      { type?: unknown; anyOf?: unknown }
    >
    // the ops come inline or as ops_file
    expect(apply.inputSchema.required).toEqual(['file'])
    expect(props.dry_run?.type).toBe('boolean')
    expect(props.ops?.type).toBe('array')
    expect(apply.annotations?.readOnlyHint).toBe(false)
    expect(apply.annotations?.openWorldHint).toBe(false)
    expect(tools.find((t) => t.name === 'docs_read')!.annotations?.readOnlyHint).toBe(true)
    expect(tools.find((t) => t.name === 'pdf_read')!.annotations?.readOnlyHint).toBe(true)
  })

  type Schema = {
    type?: unknown
    enum?: unknown[]
    items?: Schema
    anyOf?: Schema[]
    properties?: Record<string, Schema>
    required?: string[]
    description?: string
  }
  const OPS_TOOLS: Record<string, GuideDomain> = {
    docs_apply: 'docs',
    sheet_apply: 'sheets',
    slides_apply: 'slides',
    design_apply: 'design',
    music_apply: 'music',
    svg_apply: 'svg',
    audio_apply: 'audio',
    subtitles_apply: 'subtitles',
    image_apply: 'image',
    pdf_apply: 'pdf',
  }
  const opsParam = async (tool: string): Promise<Schema> => {
    const { tools } = await client.listTools()
    const props = tools.find((t) => t.name === tool)!.inputSchema.properties as Record<
      string,
      Schema
    >
    return props.ops!
  }

  it('ops are advertised without their names and the guide lists them', async () => {
    for (const [tool, domain] of Object.entries(OPS_TOOLS)) {
      const ops = await opsParam(tool)
      expect(ops.type).toBe('array')
      expect(ops.items!.required).toEqual(['op'])
      const guide = await runJson(['guide', domain, '--json'], ctx)
      const listed = guide.ok!.detail!.ops as { op: string; available?: false }[]
      const callable = listed.filter((o) => o.available !== false).map((o) => o.op)
      expect(ops.items!.properties!.op).toEqual({ type: 'string' })
      expect(callable).toEqual(
        (await loadCatalog(domain)).ops.filter((o) => o.available !== false).map((o) => o.op),
      )
      // the fields come from the guide of each group
      const group = (guide.ok!.detail!.groups as { name: string }[])[0]!.name
      const text = await call('guide', { domain, topic: group })
      expect(text.isError).toBe(false)
      expect(text.text.length).toBeGreaterThan(100)
      const description = (await client.listTools()).tools.find((t) => t.name === tool)!.description
      expect(description).toContain(`guide("${domain}", <group>)`)
    }
  })

  it('types cells, data and create_pptx ops from the same catalogs', async () => {
    const { tools } = await client.listTools()
    const props = (name: string) =>
      tools.find((t) => t.name === name)!.inputSchema.properties as Record<string, Schema>
    expect(props('sheet_apply').cells!.items!.required).toEqual(['cell'])
    expect(props('create_xlsx').data!.anyOf).toHaveLength(2)
    expect(props('merge').data!.anyOf).toHaveLength(2)
    expect(props('create_pptx').ops!.items).toEqual((await opsParam('slides_apply')).items)
  })

  it('emits no schema construct that Gemini or strict clients reject, within the size budget', async () => {
    // measured with every library present, as in a full checkout, so a sparse tree or the
    // npm package (which list fewer tools) cannot hide an overrun. What ships has the default
    // switches: 3D and the Beta formats off, SVG on. 3D on is measured too, as it comes next;
    // with both on the list is over the budget, for whoever switches the second one on to mend.
    // The UTF-8 bytes a client receives, over stdio and over HTTP (whose instructions and
    // remote tools differ)
    const listFull = async (with3d: boolean, mode: 'stdio' | 'http' = 'stdio') => {
      const on =
        mode === 'http'
          ? createContext({
              cwd: tempDir(),
              env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
              log: () => {},
              mode,
              baseUrl: 'http://127.0.0.1:1',
            })
          : ctx
      const full = await createMcpServer(on, {
        registry: defaultRegistry(with3d),
        with3d,
        libraries: { templates: true, music: true, pictures: true, svgAssets: true },
      })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await full.connect(a)
      const fullClient = new Client({ name: 'test', version: '0' })
      await fullClient.connect(b)
      const list = await fullClient.listTools().finally(async () => {
        await fullClient.close()
        if (on !== ctx) disposeContext(on)
      })
      expect(list.tools.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          ...['design_templates', 'design_pictures', 'music_library_search', 'svg_asset_search'],
        ]),
      )
      for (const tool of list.tools) {
        const { $schema: _draft, ...schema } = tool.inputSchema as Record<string, unknown>
        expect(forbiddenConstructs(schema), tool.name).toEqual([])
      }
      return Buffer.byteLength(JSON.stringify(list))
    }
    const bytes = await listFull(false)
    const with3d = await listFull(true)
    const http = await listFull(true, 'http')
    const shippedHttp = await listFull(false, 'http')
    // The apply tools list their ops by name and the guide tool gives the fields
    // (docs/spec/agent-editors.md, Guides and the token budget): 45 KB, about 11k tokens,
    // down from 114 KB when every op's schema was advertised (2026-10-17). The eight music
    // tools add 7.6 KB (2026-10-25: 55.0 KB); every schema closed with
    // additionalProperties: false adds 1.4 KB (2026-11-05: 44 tools, 56.6 KB);
    // design_pictures, where there is an image library, about 1.3 KB (2026-11-09: 58.3 KB);
    // the four 3D scene tools about 3 KB (2026-11-12: 61.3 KB); the 3D library search, keys and
    // animation about 1.3 KB (2026-11-12: 62.6 KB); the three SVG tools about 3 KB (2026-11-12:
    // 68.6 KB with the template, picture and music libraries, 66.4 KB without the first two);
    // the four audio tools about 3.4 KB (2026-11-12: 61.0 KB); the six viewer read tools about
    // 5.1 KB (2026-11-12: 66.0 KB without design_pictures, about 67.3 KB with it); image_read and
    // image_apply 2.2 KB (2026-11-12); beta's 3D and SVG tools beside next's audio, viewer and
    // picture tools (2026-11-12: 78.0 KB without design_pictures; measured 80,208 bytes with
    // the template, picture and music libraries). Measured here with every library present
    // (2026-11-13): 82,544 bytes over the cap, 80,655 after the beta tool texts were trimmed
    // and the apply tools share one shorter wording (an atomic batch writes nothing). With
    // the 3D switch off (docs/spec/scene3d.md, Feature switch) the five model3d_* tools and
    // the guide's 3D domain drop out: 76,284 bytes off, 80,765 on (2026-11-13). convert's batch
    // (`files`, a `to` per category) with pdf_read's and render's texts trimmed: 76,369 off,
    // 80,850 on (2026-11-16). The interactive element ops with design_apply's text trimmed:
    // 76,406 off, 80,887 on (2026-11-17). convert's MP4 options with render's and convert's
    // texts trimmed: 76,412 off, 80,893 on with the keyframes guide (2026-11-18). convert's
    // design and deck exports (scale, quality, html_format; the routes grouped by
    // target in `to`) with convert's texts trimmed: 76,414 off, 80,895 on (2026-11-18). The
    // Word, Excel and SVG export routes in `to` with convert's texts trimmed again: 76,410
    // off, 80,891 on (2026-11-18).
    // ops_file and mode on every *_apply, their "atomic" sentences dropped from the tool
    // texts (agent-editors.md, Op batches), and pdf_apply with the form fields in pdf_read's
    // text (2026-11-18; the 3D tools are off in Alpha). With the export slices merged:
    // 77,903 off, 82,472 on (2026-11-18).
    // The export tool, with convert's `to` naming export and guide("export") instead of every
    // route, so new export routes cost no bytes here (conversions.md, Export front door):
    // 78,042 off, 82,611 on (2026-11-18). Both merged, with the export slices' convert
    // options: 78,215 off, 82,784 on; with the shorter audio_* texts 78,173 off, 82,742 on
    // (2026-11-18).
    // One quality option (no jpeg_quality) and mode strict|best-effort: 77,926 off, 82,479 on
    // (2026-11-18).
    // The apply tools' `ops` without the op names (`{op: string}`; guide(<domain>) lists them,
    // owner decision 2026-11-19; mcp-op-names.test.ts): 70,023 off, 74,205 on on next; with the
    // agent pack (pdf_apply's ops too): 71,441 off, 75,695 on (2026-11-19), back under the 79 KiB cap.
    // With fix/audit-bugs (setChart documented, image_apply's refusal line shorter): 71,425
    // off, 75,679 on (2026-11-19).
    // With batch32's render every, around, step and span, batch33's tts op and the API
    // renames (api/alpha-int): measured on the merge.
    // 80 KiB since 2026-11-25 (coordinator decision): batch37's svgo, folder and embed_fonts
    // parameters (convert, docs_apply, slides_apply, design_write) put the list 178 bytes over
    // 79 KiB at 81,074; their texts are already a few words and dropping them would leave an
    // agent guessing the value format.
    // design read's --masters put the list one byte over at 81,921 on; with the masters,
    // design_read, design_create, create_pptx and pdf_read texts trimmed: 77,406 off, 81,740
    // on (2026-12-02).
    // owner decision 2026-12-03: 96 KB, about 4k more tokens; trimming would invalidate 20
    // translated docs pages (the build-24 merges put the list at 81,975 on, 82,151 with .gladaudio)
    expect(bytes).toBeLessThanOrEqual(96 * 1024)
    expect(with3d).toBeLessThanOrEqual(96 * 1024)
    // UTF-8 bytes since 2026-12-06 (Codex review cli-parity-all r2)
    // HTTP was 98,971 on build 40; the remote path and out notes, repeated on about 110
    // parameters, shortened (the instructions explain uploads once): 94,473 (2026-12-12). 98,070 with the
    // subtitle tools, stems and music_check's sound, the two notes cut to a few words; no longer
    // more than stdio's 98,264 (2026-12-24)
    expect(http).toBeLessThanOrEqual(96 * 1024)
    expect(shippedHttp).toBeLessThanOrEqual(96 * 1024)
    expect(bytes).toBeLessThan(with3d)
    expect(bytes).toBeGreaterThan(30 * 1024)
  })

  it('leaves op validation to the CLI: a typo or a wrong field type gets the structured op error', async () => {
    const pptx = join(dir, 'typed.pptx')
    const created = await call('create_pptx', {
      ops: [
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'textbox',
          offset: { x: 914400, y: 914400, cx: 3657600, cy: 914400 },
          paragraphs: [{ runs: [{ text: 'Hello' }] }],
        },
      ],
      out: pptx,
    })
    expect(created.isError).toBe(false)
    const read = await call('slides_read', { file: pptx })
    const el = read.json().detail.pages[0].elements[0].id as string

    const typo = await call('slides_apply', {
      file: pptx,
      ops: [{ op: 'setTxt', target: { slide: 0, el }, paragraphs: [] }],
    })
    expect(typo.isError).toBe(true)
    expect(typo.text).not.toContain('Input validation error')
    expect(typo.json().detail.failures[0]).toMatchObject({
      index: 0,
      op: 'setTxt',
      code: 'unknown_op',
      did_you_mean: 'setText',
    })

    const wrongType = await call('slides_apply', {
      file: pptx,
      ops: [{ op: 'setText', target: { slide: 0, el }, paragraphs: 'nope' }],
    })
    expect(wrongType.isError).toBe(true)
    expect(wrongType.json().detail.failures[0]).toMatchObject({
      index: 0,
      op: 'setText',
      code: 'op_rejected',
      usage: expect.stringContaining('setText {paragraphs:'),
    })

    const docx = join(dir, 'typed.docx')
    copyFileSync(DOCX, docx)
    const docsTypo = await call('docs_apply', {
      file: docx,
      ops: [{ op: 'findReplac', find: 'a', replace: 'b' }],
    })
    expect(docsTypo.isError).toBe(true)
    expect(docsTypo.json().detail.failures[0]).toMatchObject({
      code: 'unknown_op',
      did_you_mean: 'findReplace',
    })
  })

  it('names MCP parameters in reading hints without changing document text', async () => {
    const file = join(dir, 'lines.txt')
    writeFileSync(file, 'use --range here\nsecond')
    const result = await call('text_read', { file, max_lines: 1 })
    expect(result.json().summary).toContain('use --range here')
    expect(result.json().summary).toContain('`range` 2-2')
    const pdf = writeMinimalPdf(join(dir, 'many.pdf'), Array(21).fill('Page'))
    expect((await call('pdf_read', { file: pdf })).json().detail.truncated).toContain(
      '`range` 21-21',
    )
  })

  it('reads one PDF page headless through pdf_read', async () => {
    const pdf = writeMinimalPdf(join(dir, 'two.pdf'), ['First page', 'Second page'])
    const r = await call('pdf_read', { file: pdf, page: 2, max_chars: 6 })
    expect(r.isError).toBe(false)
    expect(r.json().detail).toMatchObject({
      pages: 2,
      range: '2-2',
      pages_read: [{ page: 2, text: 'Second…(+5 chars)', truncated: true }],
    })
  })

  it('runs a read-only command and returns the JSON envelope', async () => {
    const r = await call('info', { file: DOCX })
    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ status: 'ok', tool: 'info', detail: { format: 'docx' } })
  })

  it('returns command errors as isError with the machine-readable reason', async () => {
    const r = await call('info', { file: join(dir, 'missing.docx') })
    expect(r.isError).toBe(true)
    expect(r.json()).toMatchObject({ status: 'error', exit_code: 2, code: 'file_not_found' })
  })

  it('advertises every tool with additionalProperties false', async () => {
    const { tools } = await client.listTools()
    for (const tool of tools)
      expect(tool.inputSchema, tool.name).toMatchObject({ additionalProperties: false })
  })

  it('refuses an unknown parameter with did-you-mean and leaves the file alone', async () => {
    const copy = join(dir, 'strict.docx')
    copyFileSync(DOCX, copy)
    const before = readFileSync(copy)
    for (const typo of ['dryrun', 'dryRun']) {
      const r = await call('docs_apply', {
        file: copy,
        ops: [{ op: 'findReplace', find: 'a', replace: 'b' }],
        [typo]: true,
      })
      expect(r.isError).toBe(true)
      expect(r.json()).toMatchObject({
        status: 'error',
        code: 'unknown_parameter',
        detail: { unknown: [typo] },
      })
      expect(r.json().suggestion).toContain('`dry_run`')
    }
    expect(readFileSync(copy).equals(before)).toBe(true)
    const deck = await call('deck_build', { dir: join(dir, 'nodeck'), outt: 'x.pptx' })
    expect(deck.json()).toMatchObject({ code: 'unknown_parameter' })
    expect(deck.json().suggestion).toContain('`out`')
    const live = await call('live_status', { ap: 'web' })
    expect(live.json()).toMatchObject({ code: 'unknown_parameter' })
  })

  it('refuses two ways of giving the same content, and an output of another type', async () => {
    const both = await call('create_docx', {
      markdown: '# a',
      html: '<p>b</p>',
      out: join(dir, 'both.docx'),
    })
    expect(both.json()).toMatchObject({
      code: 'invalid_argument',
      detail: { given: ['markdown', 'html'] },
    })
    expect(existsSync(join(dir, 'both.docx'))).toBe(false)
    const deck = await call('create_pptx', {
      ops: [{ op: 'addSlide' }],
      spec: { pages: [] },
      out: join(dir, 'both.pptx'),
    })
    expect(deck.json()).toMatchObject({ code: 'invalid_argument' })
    expect(deck.json().message).toContain('not both')
    const txt = await call('create_docx', { markdown: '# a', out: join(dir, 'a.txt') })
    expect(txt.json()).toMatchObject({ code: 'invalid_argument' })
    expect(txt.json().message).toContain('writes a .docx file')
    expect(existsSync(join(dir, 'a.txt'))).toBe(false)
  })

  it('words command errors in MCP terms: parameter names, never a scratch path', async () => {
    const copy = join(dir, 'terms.docx')
    copyFileSync(DOCX, copy)
    const empty = await call('docs_apply', { file: copy, ops: [] })
    expect(empty.isError).toBe(true)
    expect(empty.text).not.toContain(ctx.scratchDir)
    expect(empty.text).not.toContain('gladoffice-mcp-')
    expect(empty.json().message).toBe('ops: expected a non-empty array of ops')
    const range = await call('docs_read', { file: copy, range: 'x' })
    expect(range.json().message).toMatch(/^`range` must look like/)
    const exists = await call('create_docx', { markdown: '# a', out: copy })
    expect(exists.json().message).toContain('(use `force` to overwrite)')
    expect(exists.text).not.toMatch(/--[a-z]/)
  })

  it('applies inline ops to a document without any file from the client', async () => {
    const copy = join(dir, 'edit.docx')
    copyFileSync(DOCX, copy)
    const before = await call('docs_read', { file: copy, range: '0', full: true })
    const first = (before.json().detail.items[0].text as string).split(' ')[0]!
    const r = await call('docs_apply', {
      file: copy,
      ops: [{ op: 'findReplace', find: first, replace: 'GLADOFFICE' }],
    })
    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ status: 'ok', tool: 'docs_apply', output_path: copy })
    const after = await call('docs_read', { file: copy, range: '0', full: true })
    expect(after.json().detail.items[0].text).toContain('GLADOFFICE')
  })

  it('puts the envelope first and spells out the lost ops after it, without isError', async () => {
    const textbox = (slide: number, text: string) => ({
      op: 'addElement',
      target: { slide },
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 3657600, cy: 914400 },
      paragraphs: [{ runs: [{ text }] }],
    })
    const pptx = join(dir, 'partial.pptx')
    const created = await call('create_pptx', { ops: [textbox(0, 'Hello')], out: pptx })
    expect(created.isError).toBe(false)
    const r = await call('slides_apply', {
      file: pptx,
      ops: [textbox(0, 'one'), textbox(7, 'nope'), textbox(0, 'three')],
      mode: 'best-effort',
    })
    expect(r.isError).toBe(false)
    expect(r.content).toHaveLength(2)
    const [first, second] = r.content as { text: string }[]
    expect(second!.text.split('\n')[0]).toBe('partial: 2 of 3 ops applied, 1 failed')
    expect(second!.text).toMatch(/\n {2}op 1 \(addElement\): .+/)
    const envelope = JSON.parse(first!.text)
    expect(envelope).toMatchObject({ status: 'partial', tool: 'slides_apply' })
    expect(envelope.detail.batch).toEqual({ total: 3, applied: 2, failed: 1, skipped: 0 })
    expect(envelope.detail.failures[0].index).toBe(1)

    const clean = await call('slides_apply', { file: pptx, ops: [textbox(0, 'seven')] })
    expect(clean.isError).toBe(false)
    expect(clean.content).toHaveLength(1)
  })

  it('the MCP convert tool exports an SVG to PDF', async () => {
    const svg = join(dir, 'mcp-drawing.svg')
    writeFileSync(
      svg,
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="50" cy="50" r="40" fill="#ff8800"/></svg>',
    )
    const r = await call('convert', {
      file: svg,
      to: 'pdf',
      out: join(dir, 'mcp-drawing.pdf'),
      time: 250,
    })
    expect(r.isError, r.text).toBe(false)
    expect(readFileSync(join(dir, 'mcp-drawing.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
    // svg export's options are convert's parameters (MCP has no svg export tool)
    expect(r.text).toContain('"time":250')
  }, 120_000)

  it('the convert tool converts a batch', async () => {
    const batch = join(dir, 'batch-in')
    mkdirSync(join(batch, 'more'), { recursive: true })
    writeFileSync(join(batch, 'a.md'), '# A\n')
    writeFileSync(join(batch, 'more', 'b.md'), '# B\n')
    writeFileSync(join(batch, 'c.csv'), 'x,y\n1,2\n')
    const { tools } = await client.listTools()
    const props = tools.find((t) => t.name === 'convert')!.inputSchema.properties as Record<
      string,
      { type?: string }
    >
    expect(props.files!.type).toBe('array')
    const out = join(dir, 'batch-out')
    const r = await call('convert', {
      files: [join(batch, '**', '*.md'), join(batch, 'c.csv')],
      to: 'code=html',
      out,
    })
    expect(r.isError, r.text).toBe(false)
    // a skipped file makes the batch partial: the envelope first, then its summary
    expect((r.content as { text: string }[])[1]!.text).toMatch(/^partial: /)
    const { detail } = r.json()
    expect(detail.converted).toHaveLength(2)
    expect(detail.skipped).toEqual([
      expect.objectContaining({ message: 'no --to for its category sheets' }),
    ])
    expect(readFileSync(join(out, 'b.html'), 'utf8')).toContain('<h1')
  }, 120_000)

  it('the convert tool runs a recipe, and alone it says its steps', async () => {
    const recipe = join(dir, 'half.recipe.json')
    const steps = [{ step: 'export', options: { to: 'html' } }]
    writeFileSync(recipe, JSON.stringify({ version: 1, name: 'Web', steps }))
    writeFileSync(join(dir, 'by-recipe.md'), '# By recipe\n')
    const told = await call('convert', { recipe })
    expect(told.isError, told.text).toBe(false)
    expect(told.json().detail.steps).toEqual(steps)
    const out = join(dir, 'recipe-out')
    const r = await call('convert', { files: [join(dir, 'by-recipe.md')], recipe, out })
    expect(r.isError, r.text).toBe(false)
    expect(readFileSync(join(out, 'by-recipe.html'), 'utf8')).toContain('By recipe')
  }, 120_000)

  it('mcp music tools: create, apply, check, render and convert over the protocol', async () => {
    const instructions = client.getInstructions() ?? ''
    expect(instructions).toContain(
      'music_read → guide("music", <group>) → music_apply → music_check → music_render',
    )
    const { tools } = await client.listTools()
    for (const name of [
      'music_read',
      'music_apply',
      'music_check',
      'music_create',
      'music_render',
      'music_harmonize',
      'music_library_search',
      'music_library_open',
    ])
      expect(tools.map((t) => t.name)).toContain(name)
    const song = join(dir, 'mcp-song.gladmusic')
    const created = await call('music_create', {
      out: song,
      key: 'G major',
      bpm: 90,
      style: 'ballad',
    })
    expect(created.isError, created.text).toBe(false)
    const fromAbc = await call('music_create', {
      out: join(dir, 'mcp-abc.gladmusic'),
      abc: 'X:1\nT:Scale\nM:4/4\nL:1/4\nK:C\nC D E F | G A B c |\n',
    })
    expect(fromAbc.isError, fromAbc.text).toBe(false)
    expect(fromAbc.json().detail.bars).toBe(2)
    const read = await call('music_read', { file: song })
    expect(read.json().detail.text).toContain('Tempo 90 BPM, G major, 4/4')
    const melody = {
      op: 'paste',
      section: 'a',
      bar: 1,
      clip: {
        format: 'gladmusic-clip',
        version: 1,
        kind: 'notes',
        events: [67, 67, 74, 74].map((pitch) => ({ pitch, dur: { base: 4 } })),
      },
    }
    const applied = await call('music_apply', {
      file: song,
      ops: [melody, { op: 'harmonize', section: 'a', toBar: 1 }],
    })
    expect(applied.isError, applied.text).toBe(false)
    expect(applied.json().detail.check.errors).toBe(0)
    const rejected = await call('music_apply', { file: song, ops: [{ op: 'set_tempo', bpm: 3 }] })
    expect(rejected.isError).toBe(true)
    expect(rejected.json()).toMatchObject({ code: 'unknown_op' })
    expect(rejected.json().message).toMatch(/^op 0 \(set_tempo\) rejected/)
    const check = await call('music_check', { file: song })
    expect(check.json().detail.counts.error).toBe(0)
    const harmony = await call('music_harmonize', { file: song, section: 'a', to_bar: 1 })
    expect(harmony.json().detail.chords[0].symbol).toBe('G')
    const wav = join(dir, 'mcp-song.wav')
    const rendered = await call('music_render', { file: song, out: wav, end: 2 })
    expect(rendered.isError, rendered.text).toBe(false)
    expect(rendered.json().detail.silent).toBe(false)
    expect(readFileSync(wav).subarray(0, 4).toString()).toBe('RIFF')
    const xml = await call('convert', { file: song, to: 'musicxml' })
    expect(xml.isError, xml.text).toBe(false)
    expect(readFileSync(join(dir, 'mcp-song.musicxml'), 'utf8')).toContain('<score-partwise')
    const back = await call('convert', {
      file: join(dir, 'mcp-song.musicxml'),
      to: 'gladmusic',
      out: join(dir, 'back.gladmusic'),
    })
    expect(back.isError, back.text).toBe(false)
    const found = await call('music_library_search', { query: 'piano', limit: 2 })
    const id = found.json().detail.pieces[0].id as string
    const opened = await call('music_library_open', { id, out: join(dir, 'lib.gladmusic') })
    expect(opened.isError, opened.text).toBe(false)
    const guide = await call('guide', { domain: 'music', topic: 'tracks' })
    expect(guide.text).toContain('freezeTrack')
    const resource = await client.readResource({ uri: 'gladoffice://guide/music' })
    expect((resource.contents[0] as { text: string }).text).toContain('setLyrics')
  })

  it('music_library_search sorts the real catalogue through MCP', async () => {
    const found = await call('music_library_search', { sort: 'popularity', limit: 2 })
    expect(found.isError, found.text).toBe(false)
    expect(found.json().detail.pieces.map((p: { id: string }) => p.id)).toEqual([
      'classical-beethoven-fur-elise',
      'classical-beethoven-symphony-5-1',
    ])
    const bad = await call('music_library_search', { sort: 'random' })
    expect(bad.isError).toBe(true)
  })

  it('serves the guides as plain text tools and as resources', async () => {
    const r = await call('guide', { domain: 'docs' })
    expect(r.isError).toBe(false)
    expect(r.text).toContain('Word ops')
    expect(() => r.json()).toThrow()
    const { resources } = await client.listResources()
    expect(resources.map((x) => x.uri)).toContain('gladoffice://guide/slides/spec')
    const spec = await client.readResource({ uri: 'gladoffice://guide/slides/spec' })
    expect((spec.contents[0] as { text: string }).text.length).toBeGreaterThan(200)
    const guide = await client.readResource({ uri: 'gladoffice://guide/design/design' })
    expect((guide.contents[0] as { text: string }).text).toBe(DESIGN_GUIDE)
    const motion = await client.readResource({ uri: 'gladoffice://guide/design/video-motion' })
    expect((motion.contents[0] as { text: string }).text).toBe(VIDEO_MOTION_GUIDE)
    const topic = await call('guide', { domain: 'design', topic: 'video-motion' })
    expect(topic.text).toBe(VIDEO_MOTION_GUIDE)
    const recipes = await client.readResource({ uri: 'gladoffice://guide/design/video-recipes' })
    expect((recipes.contents[0] as { text: string }).text).toBe(VIDEO_RECIPES_GUIDE)
    expect((await call('guide', { domain: 'design', topic: 'video-recipes' })).text).toBe(
      VIDEO_RECIPES_GUIDE,
    )
    const flyThrough = await client.readResource({
      uri: 'gladoffice://guide/design/fly-through-recipes',
    })
    expect((flyThrough.contents[0] as { text: string }).text).toBe(FLY_THROUGH_GUIDE)
    expect((await call('guide', { domain: 'design', topic: 'fly-through-recipes' })).text).toBe(
      FLY_THROUGH_GUIDE,
    )
    const keyframes = await client.readResource({ uri: 'gladoffice://guide/design/keyframes' })
    expect((keyframes.contents[0] as { text: string }).text).toBe(keyframesGuide())
    expect((await call('guide', { domain: 'design', topic: 'keyframes' })).text).toBe(
      keyframesGuide(),
    )
    // the Animate panel's catalogue, generated from its rows (agent-editors.md, Motion catalogue)
    const effects = await client.readResource({ uri: 'gladoffice://guide/design/effects' })
    expect((effects.contents[0] as { text: string }).text).toBe(EFFECTS_TOPIC.text())
    expect((await call('guide', { domain: 'design', topic: 'effects' })).text).toMatch(
      /- whip-pan: [\s\S]*- drift: /,
    )
    const explainer = await client.readResource({
      uri: 'gladoffice://guide/design/video-explainer',
    })
    expect((explainer.contents[0] as { text: string }).text).toBe(VIDEO_EXPLAINER_GUIDE)
    expect((await call('guide', { domain: 'design', topic: 'video-explainer' })).text).toBe(
      VIDEO_EXPLAINER_GUIDE,
    )
  })

  it('walks the deck stages in order and refuses to skip one', async () => {
    const deck = join(dir, 'deck')
    const text = (t: string) => ({
      type: 'text',
      x: 80,
      y: 80,
      w: 800,
      h: 80,
      paragraphs: [{ runs: [{ text: t, sizePt: 28, bold: true, color: '#112233' }] }],
    })
    const early = await call('deck_page', { dir: deck, index: 0, page: { elements: [text('x')] } })
    expect(early.isError).toBe(true)
    expect(early.json().suggestion).toContain('deck_start')

    const outlinePage = (title: string, type: string, layout: string) => ({
      title,
      type,
      layout,
      brief: `${title}: three cards with the real 2024 figures from the brief, one source line under each card.`,
      image_queries: [],
    })
    const start = await call('deck_start', {
      dir: deck,
      style: '# Style\n\nPalette: #112233 on white.',
      outline: {
        core_hook: 'Two pages, both built',
        pages: [
          outlinePage('Cover', 'cover', 'cover_typography_hero'),
          outlinePage('Close', 'closing', 'closing_cta'),
        ],
      },
    })
    expect(start.isError).toBe(false)
    const started = start.json()
    expect(started.detail.pages.map((p: { title: string }) => p.title)).toEqual(['Cover', 'Close'])
    expect(started.detail.guides.design).toContain('style')
    expect(existsSync(join(deck, 'style.md'))).toBe(true)

    // an outline that fails its check leaves the deck's files as they were
    const outlineBefore = readFileSync(join(deck, 'outline.json'), 'utf8')
    const styleBefore = readFileSync(join(deck, 'style.md'), 'utf8')
    const badStart = await call('deck_start', {
      dir: deck,
      style: '# Other style',
      outline: { core_hook: 'x', pages: [outlinePage('Cover', 'cover', 'no_such_layout')] },
    })
    expect(badStart.isError).toBe(true)
    expect(readFileSync(join(deck, 'outline.json'), 'utf8')).toBe(outlineBefore)
    expect(readFileSync(join(deck, 'style.md'), 'utf8')).toBe(styleBefore)

    const blocked = await call('deck_build', { dir: deck })
    expect(blocked.isError).toBe(true)
    expect(blocked.json().detail.missing_pages).toEqual([0, 1])

    const skipped = await call('deck_page', {
      dir: deck,
      index: 1,
      page: { title: 'Close', type: 'closing', layout: 'closing_cta', elements: [text('Close')] },
    })
    expect(skipped.isError).toBe(true)
    expect(skipped.json().suggestion).toContain('page 0')

    const wrong = await call('deck_page', {
      dir: deck,
      index: 0,
      page: { title: 'Cover', type: 'closing', layout: 'closing_cta', elements: [text('Cover')] },
    })
    expect(wrong.isError).toBe(true)
    expect(wrong.json().detail.kept).toBe(false)
    expect(existsSync(join(deck, 'pages', '01.json'))).toBe(false)
    expect(wrong.json().detail.missing_pages).toEqual([0, 1])

    const p0 = await call('deck_page', {
      dir: deck,
      index: 0,
      page: {
        title: 'Cover',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [text('Cover')],
      },
    })
    expect(p0.isError).toBe(false)
    expect(p0.json().detail.missing_pages).toEqual([1])
    expect(p0.json().detail.hint).toContain('page 1')
    expect(p0.json().summary).toContain('01.json')
    expect(p0.json().summary).not.toContain('pending')

    // a page kept with an off-palette colour: the findings come before the next page
    const offPalette = await call('deck_page', {
      dir: deck,
      index: 0,
      page: {
        title: 'Cover',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [
          text('Cover'),
          { type: 'shape', shape: 'rect', x: 80, y: 300, w: 300, h: 100, fill: '#00AA00' },
        ],
      },
    })
    expect(offPalette.isError).toBe(false)
    expect(offPalette.json().detail.hint).toMatch(/^fix the 1 finding/)
    expect(offPalette.json().detail.hint).toContain('index 0')

    const bad = await call('deck_page', { dir: deck, index: 5, page: { elements: [text('x')] } })
    expect(bad.isError).toBe(true)
    expect(bad.json().code).toBe('out_of_range')

    const p1 = await call('deck_page', {
      dir: deck,
      index: 1,
      page: { title: 'Close', type: 'closing', layout: 'closing_cta', elements: [text('Close')] },
    })
    expect(p1.isError).toBe(false)
    expect(p1.json().detail.hint).toContain('deck_build')

    const built = await call('deck_build', { dir: deck })
    expect(built.isError).toBe(false)
    expect(built.json().output_path).toBe(join(deck, 'deck.pptx'))
    expect(readFileSync(join(deck, 'deck.pptx')).byteLength).toBeGreaterThan(1000)

    const out = join(dir, 'existing.pptx')
    writeFileSync(out, 'keep')
    const refused = await call('deck_build', { dir: deck, out })
    expect(refused.json().code).toBe('output_exists')
    expect(readFileSync(out, 'utf8')).toBe('keep')
    expect(refused.text).not.toContain('--force')
    expect(refused.json().suggestion).toContain('`out`')
    const wrongType = await call('deck_build', { dir: deck, out: join(dir, 'wrong.docx') })
    expect(wrongType.json().message).not.toContain('--type')
    expect(refused.json().suggestion).toContain('`force`')
    expect((await call('deck_build', { dir: deck, out, force: true })).isError).toBe(false)
    expect(readFileSync(out).byteLength).toBeGreaterThan(1000)

    const replaced = await call('deck_replace', {
      dir: deck,
      index: 1,
      page: { title: 'Close', type: 'closing', layout: 'closing_cta', elements: [text('Thanks')] },
    })
    expect(replaced.isError).toBe(false)
    expect(replaced.json().detail.slide).toBe(1)
    expect(replaced.json().detail.id).toMatch(/^s_\d+$/)
    expect(replaced.json().detail.id).toBe(replaced.json().detail.replaced_id)
    const read = await call('slides_read', { file: join(deck, 'deck.pptx'), slide: 1, full: true })
    expect(read.text).toContain('Thanks')

    const broken = await call('deck_replace', {
      dir: deck,
      index: 1,
      page: {
        title: 'Close',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [text('Nope')],
      },
    })
    expect(broken.isError).toBe(true)
    expect(readFileSync(join(deck, 'pages', '02.json'), 'utf-8')).toContain('Thanks')
  })

  it('keeps the deck tools inside GLADOFFICE_ALLOWED_ROOTS', async () => {
    const inside = join(dir, 'roots')
    const ctx2 = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: inside },
      log: () => {},
    })
    const server = await createMcpServer(ctx2, { registry })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client2 = new Client({ name: 'test2', version: '0' })
    await client2.connect(b)
    try {
      const r = await client2.callTool({
        name: 'deck_start',
        arguments: {
          dir: join(dir, 'outside'),
          style: '# s',
          outline: { core_hook: 'x', pages: [] },
        },
      })
      expect(r.isError).toBe(true)
      const text = (r.content as { text: string }[])[0]!.text
      expect(JSON.parse(text).code).toBe('outside_allowed_roots')
      expect(existsSync(join(dir, 'outside'))).toBe(false)
    } finally {
      await client2.close()
      disposeContext(ctx2)
    }
  })
})
