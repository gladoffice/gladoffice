// SPDX-License-Identifier: Apache-2.0
// The in-app agent catalogs (Code & Text, the artboard editor) against the MCP server:
// docs/spec/agent-editors.md, Shared catalogs. Run by agent-catalog-parity.test.ts with the
// 3D switch off and agent-catalog-parity-3d.test.ts with it on (docs/spec/scene3d.md,
// Feature switch).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promptPath } from '@gladoffice/stylepick/prompt'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { textTools } from '@gladoffice/code/agent/tools'
import { TEXT_RENDER } from '@gladoffice/code/agent/render'
import { artboardTools } from '@gladoffice/artboard/agent/tools'
import { VIDEO_MOTION_NEUTRAL } from '@gladoffice/artboard/agent/video-motion-guide'
import { musicTools } from '@gladoffice/music/agent/surface'
import { sceneTools } from '@gladoffice/scene3d-core/agent'
import type { AgentContext } from '@gladoffice/platform'
import { createSvgAgentSurface } from '@gladoffice/svg/agent/surface'
import { createBlankProject } from '@gladoffice/svg/model/factories'
import { svgOpCatalogBody } from '@gladoffice/svg/agent-ops'
import { audioTools } from '@gladoffice/audio/agent/surface'
import { subtitleTools } from '@gladoffice/subtitles/agent/surface'
import { defaultRegistry } from '../src/cli'
import { designOpCatalog } from '../src/formats/design'
import { DOC_INFO_OP } from '../src/formats/doc-info'
import { textOpCatalog } from '../src/formats/text'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

type Schema = Record<string, unknown> & {
  properties?: Record<string, Schema>
  items?: Schema
  required?: string[]
}

/** What each side has that the other cannot: MCP tools write files, in-app tools need the live editor. */
const MCP_ONLY = {
  design: ['design_create'],
  text: [] as string[],
  // the library tools are the workspace control's in the app (apps/web/src/control.ts)
  music: [
    'music_create',
    'music_render',
    'music_conform',
    'music_library_search',
    'music_library_open',
  ],
  model3d: ['model3d_create'],
  svg: ['svg_create'],
  audio: ['audio_render', 'audio_pack', 'audio_unpack'],
  subtitles: [] as string[],
}
const IN_APP_ONLY = {
  design: [
    'write_design',
    'restyle_design',
    'add_slide',
    'set_slide_notes',
    // measured with the browser's fonts; a picture goes into a file with its path instead
    'measure_text',
    'picture_replace',
    // the app's Export dialog; the CLI converts and renders instead (docs/spec/video.md, 6)
    'export_video',
    // the user's own AI provider draws it; the CLI and MCP have no provider and no key
    'generate_picture',
    // `guide audio sounds --query`, MCP guide("audio", "sounds") with query: the tool list has no room
    'sound_search',
  ],
  // the open project's files; the CLI reads and edits any file with text_read and text_apply
  // (docs/spec/editors/code-text.md, Project folder)
  text: ['text_project_read', 'text_project_write'],
  music: [] as string[],
  // the render draws with the browser's WebGL; the command line renders nothing
  model3d: ['model3d_render'],
  svg: [] as string[],
  audio: ['sound_search'],
  subtitles: [] as string[],
}
/**
 * in-app tools an outside agent reaches as an op of the domain's apply tool, not as an MCP
 * tool (the tool list's size budget, mcp.test.ts): svg_trace is svg_apply's traceImage
 * (docs/spec/svg-editor.md, AI, Trace and assets)
 */
const AS_OP: Record<string, string> = { svg_trace: 'traceImage' }
/** shared tools without the domain's prefix: the style tool (docs/spec/ai.md) */
const UNPREFIXED = {
  design: ['style_prompt'],
  text: [] as string[],
  music: [] as string[],
  model3d: [] as string[],
  svg: [] as string[],
  audio: [] as string[],
  subtitles: [] as string[],
}
/**
 * The template and picture tools keep their in-app names; their MCP names follow the
 * command (docs/spec/agent-editors.md, Shared catalogs).
 */
const MCP_NAME: Record<string, string> = {
  template_search: 'design_templates',
  apply_template: 'design_apply_template',
  write_content: 'design_write',
  picture_search: 'design_pictures',
}
const mcpName = (inApp: string) => MCP_NAME[inApp] ?? inApp
/** shared tools that read the catalogue (or, text_list, a folder), not a file */
const NO_FILE = ['design_templates', 'style_prompt', 'model3d_library_search', 'text_list']
/**
 * same tool, own input: the in-app guide reads the open editor's topics, the MCP guide takes a
 * domain; the in-app picture_search ranks for a frame of the open document, the MCP
 * design_pictures keeps an orientation and returns file paths (docs/spec/ai.md, Outside
 * agents, Library pictures); the MCP SVG asset tools read the library from disk and take
 * the file, a page and a language (ai.md, Outside agents, Library SVG assets); Code & Text's
 * render draws its preview pane, which the MCP render of a file does not draw for Markdown,
 * HTML, CSV or SVG text (agent-editors.md, Render): headless only, offered through the live
 * connection
 */
const OWN_INPUT = ['guide', 'picture_search', 'svg_asset_search', 'svg_asset_insert', 'render']

/** The SVG editor's tools, from its surface over a blank drawing (the tools need no live editor). */
async function svgTools(): Promise<{ tool: { name: string; inputSchema: unknown } }[]> {
  const editor = {
    document: { project: createBlankProject(), edits: documentEdits({ onDirty() {} }) },
    selection: { selectedIds: [], selectedBoneId: null },
    playback: { currentTime: 0 },
  }
  const surface = createSvgAgentSurface({ editor: editor as never })
  const reply = await surface.inspect({})
  if (!reply.ok) throw new Error(reply.message)
  return (reply.value as AgentContext).manifest.tools.map((tool) => ({ tool }))
}

/** The parity tests with the build's 3D switch (each test file sets it). */
export function describeCatalogParity(): void {
  describe(`agent catalog parity, 3D ${FEATURE_3D ? 'on' : 'off'}`, () => {
    let ctx: McpContext
    let client: Client
    let mcp: Map<string, Schema>

    beforeAll(async () => {
      const data = tempDir()
      const path = join(data, promptPath('woodcut', 'en'))
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, JSON.stringify({ woodcut: promptData('woodcut', 'en') }))
      ctx = createContext({
        cwd: tempDir(),
        env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_STYLEPICK_DATA: data },
        log: () => {},
      })
      const server = await createMcpServer(ctx, { registry: defaultRegistry() })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await server.connect(a)
      client = new Client({ name: 'parity', version: '0' })
      await client.connect(b)
      const { tools } = await client.listTools()
      mcp = new Map(tools.map((t) => [t.name, t.inputSchema as Schema]))
    })

    afterAll(async () => {
      await client.close()
      disposeContext(ctx)
    })

    it('the MCP server lists the same tools as the in-app catalog', async () => {
      const domains = {
        text: { prefix: 'text_', tools: [...textTools(), TEXT_RENDER] },
        design: {
          prefix: 'design_',
          tools: Object.values(artboardTools()).flat(),
        },
        music: { prefix: 'music_', tools: musicTools() },
        // the 3D editor and its tools only with the 3D switch on
        ...(FEATURE_3D ? { model3d: { prefix: 'model3d_', tools: sceneTools() } } : {}),
        svg: { prefix: 'svg_', tools: await svgTools() },
        audio: { prefix: 'audio_', tools: audioTools() },
        subtitles: { prefix: 'subtitles_', tools: subtitleTools() },
      }
      // the library search stays: addModel3d takes its ids (scene3d.md, Feature switch)
      if (!FEATURE_3D)
        expect([...mcp.keys()].filter((n) => n.startsWith('model3d_'))).toEqual([
          'model3d_library_search',
        ])
      for (const [domain, { prefix, tools }] of Object.entries(domains)) {
        const key = domain as keyof typeof IN_APP_ONLY
        const inApp = tools.map((t) => t.tool.name)
        const shared = inApp
          .filter(
            (name) =>
              !IN_APP_ONLY[key].includes(name) && !OWN_INPUT.includes(name) && !(name in AS_OP),
          )
          .map(mcpName)
        const ownInput = inApp.filter((name) => OWN_INPUT.includes(name)).map(mcpName)
        const mcpNames = [...mcp.keys()].filter(
          (name) =>
            (name.startsWith(prefix) || UNPREFIXED[key].includes(name)) && !ownInput.includes(name),
        )
        // every shared in-app tool is an MCP tool, and every MCP tool of the domain is
        // in the app unless it only makes sense on files
        expect(shared.sort()).toEqual(mcpNames.filter((n) => !MCP_ONLY[key].includes(n)).sort())
        for (const name of IN_APP_ONLY[key]) expect(mcp.has(name)).toBe(false)
        for (const name of inApp.filter((n) => n in AS_OP)) {
          expect(mcp.has(name)).toBe(false)
          expect(svgOpCatalogBody().ops.map((e) => e.op)).toContain(AS_OP[name])
        }
        for (const name of MCP_ONLY[key]) expect(mcp.has(name)).toBe(true)
        for (const tool of tools) {
          const own = tool.tool.inputSchema as Schema
          const remote = mcp.get(mcpName(tool.tool.name))
          if (!remote || OWN_INPUT.includes(tool.tool.name)) continue
          // the MCP tools take the file path where the in-app tools act on the open document
          if (!NO_FILE.includes(mcpName(tool.tool.name)))
            expect(remote.properties?.file).toBeDefined()
          expect(own.properties?.file).toBeUndefined()
          if (own.properties?.ops) {
            // the MCP apply tools name no op (agent-editors.md, Guides and the token budget);
            // the text ops stay typed on both sides
            const remoteItems = remote.properties?.ops?.items
            if (own.properties.ops.items?.anyOf)
              expect(own.properties.ops.items).toEqual(remoteItems)
            else
              expect(remoteItems).toEqual({
                type: 'object',
                properties: { op: { type: 'string' } },
                required: ['op'],
              })
            expect(own.required).toContain('ops')
            // an MCP apply takes the ops inline or as ops_file (agent-editors.md, Op batches)
            expect(remote.properties?.ops_file).toBeDefined()
          }
        }
      }
    })

    it('MCP style_prompt returns Markdown from the shared local data', async () => {
      const result = await client.callTool({
        name: 'style_prompt',
        arguments: { style: 'woodcut', kind: 'poster' },
      })
      expect(result.isError).not.toBe(true)
      const content = result.content as { type: string; text?: string }[]
      const text = content.find((c) => c.type === 'text')?.text
      expect(text).toContain('# Linocut and woodcut')
      expect(text).toContain('## Palette')
      expect(text).not.toContain('{subject}')
      const design = await client.callTool({
        name: 'style_prompt',
        arguments: { style: 'woodcut', kind: 'designmd' },
      })
      expect(design.isError).not.toBe(true)
      const md = (design.content as { type: string; text?: string }[]).find(
        (c) => c.type === 'text',
      )
      expect(md?.text).toContain('# Linocut and woodcut — design system')
      expect(md?.text).toContain('--color-primary')
      const listed = (await client.listTools()).tools.find((t) => t.name === 'style_prompt')!
      const kinds = (listed.inputSchema as unknown as { properties: { kind: { enum: string[] } } })
        .properties
      expect(kinds.kind.enum).toContain('video')
      // a video prompt ends with the latest motion guide (stylepick.md 8.1, Video)
      const video = await client.callTool({
        name: 'style_prompt',
        arguments: { style: 'woodcut', kind: 'video' },
      })
      const film = (video.content as { type: string; text?: string }[]).find(
        (c) => c.type === 'text',
      )?.text
      expect(film).toContain('Make a video in the Linocut and woodcut style.')
      expect(film?.trimEnd().endsWith(VIDEO_MOTION_NEUTRAL.trim())).toBe(true)
      const missing = await client.callTool({
        name: 'style_prompt',
        arguments: { style: 'missing' },
      })
      expect(missing.isError).toBe(true)
      expect(JSON.stringify(missing.content)).toContain('in this installation')
      expect(JSON.stringify(missing.content)).not.toMatch(/stylepick|STYLEPICK|checkout/)
    })

    it('the in-app ops schemas list every op of the shared catalogs', () => {
      const ops = (tools: ReturnType<typeof textTools>, name: string) =>
        (tools.find((t) => t.tool.name === name)!.tool.inputSchema as Schema).properties!.ops!
          .items!
      // the four text ops stay typed; the design ops are advertised by name (guide <topic>)
      const text = ops(textTools(), 'text_apply').anyOf as Schema[]
      expect(text.map((v) => (v.properties!.op!.enum as string[])[0])).toEqual(
        textOpCatalog().ops.map((o) => o.op),
      )
      // the design ops have no enum: design_apply's description names each once, by guide topic
      // (docs/spec/agent-editors.md), setDocumentInfo included (docs/spec/document-info.md, Agents)
      const apply = artboardTools().common.find((t) => t.tool.name === 'design_apply')!.tool
      expect(ops(artboardTools().common, 'design_apply').properties!.op!.enum).toBeUndefined()
      const named = new Set(apply.description.match(/\b[a-z][A-Za-z0-9]+\b/g))
      expect(named).toContain(DOC_INFO_OP)
      expect(
        designOpCatalog()
          .ops.map((o) => o.op)
          .filter((op) => !named.has(op)),
      ).toEqual([])
    })
  })
}
