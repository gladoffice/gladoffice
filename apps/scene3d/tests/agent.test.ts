// SPDX-License-Identifier: Apache-2.0
// The editor's agent surface (docs/spec/scene3d.md, AI and outside agents): created for a
// mount with an agent session, core's `./agent` loaded on the dock's first call, each apply
// one undo step of the editor's own history.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import type { EditorContext, EditorHandle, Reply } from '@gladoffice/platform'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { FakeView } from './fake-doc'

let nextDoc: SceneDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? SceneDoc.create(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})
// counts the loads of core's `./agent`
const loads = vi.hoisted(() => ({ agent: 0 }))
vi.mock('@gladoffice/scene3d-core/agent', async (importOriginal) => {
  loads.agent++
  return importOriginal()
})

// what the render tool drew from
const drawn = vi.hoisted(() => ({ sources: [] as { root?: unknown }[] }))
vi.mock('@gladoffice/scene3d-core/render', () => ({
  renderPicture: async (source: { root?: unknown }, options: { width: number; height: number }) => {
    drawn.sources.push(source)
    return {
      bytes: new Uint8Array([1]),
      mimeType: 'image/png',
      extension: 'png',
      width: options.width,
      height: options.height,
    }
  },
}))

const { mountEditor } = await import('../src/index')
const openNew = vi.fn()

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: SceneDoc

async function open(agentSessionId?: string) {
  host = document.body.appendChild(document.createElement('div'))
  doc = SceneDoc.create()
  nextDoc = doc
  const context: EditorContext = {
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    openNew,
    ...(agentSessionId ? { agentSessionId } : {}),
  }
  handle = await mountEditor(host, context)
  flushSync()
}

const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  handle?.dispose()
  handle = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

describe('the agent surface in the editor', () => {
  it('the agent surface is created only for a mount with an agent session and never imported statically', async () => {
    await open()
    expect(handle!.agent).toBeUndefined()
    handle!.dispose()
    host.remove()

    await open('session-1')
    expect(handle!.agent).toBeDefined()
    // nothing of core's ./agent before the dock asks
    expect(loads.agent).toBe(0)
    const context = value(await handle!.agent!.inspect({}))
    expect(loads.agent).toBe(1)
    expect(context.manifest.domain).toBe('scene3d')
    expect(context.manifest.tools.some((tool) => tool.name.endsWith('_apply'))).toBe(true)

    // no file of the editor imports it as a value; only `import()` (core.ts) names it
    const src = join(__dirname, '../src')
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|svelte|js)$/.test(name)) files.push(path)
      }
    }
    walk(src)
    const staticImport =
      /(?:^|\n)\s*(?:(?:import|export)(?!\s+type\b)\b[^;('"]*?from\s*|import\s*)['"]@gladoffice\/scene3d-core\/agent['"]/
    for (const code of [
      "import { createSceneAgentSurface } from '@gladoffice/scene3d-core/agent'",
      "export { sceneTools } from '@gladoffice/scene3d-core/agent'",
      "import '@gladoffice/scene3d-core/agent'",
    ])
      expect(staticImport.test(code), code).toBe(true)
    for (const code of [
      "import type { RecipeSource } from '@gladoffice/scene3d-core/agent'",
      "export type { SceneAgentHooks } from '@gladoffice/scene3d-core/agent'",
      "const load = () => import('@gladoffice/scene3d-core/agent')",
    ])
      expect(staticImport.test(code), code).toBe(false)
    expect(files.filter((file) => staticImport.test(readFileSync(file, 'utf8')))).toEqual([])
  })

  it('an agent apply is one undo step the user can undo', async () => {
    await open('session-2')
    const agent = handle!.agent!
    const { manifest } = value(await agent.inspect({}))
    const apply = manifest.tools.find((tool) => tool.name.endsWith('_apply'))!.name
    value(await agent.beginRun({ runId: 'r1', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'r1',
        call: {
          id: 'c1',
          name: apply,
          input: {
            ops: [
              { op: 'add', node: { kind: 'primitive', shape: 'box', name: 'Box' } },
              {
                op: 'add',
                node: { kind: 'primitive', shape: 'sphere', name: 'Ball', position: [2, 0, 0] },
              },
            ],
          },
        },
      }),
    )
    expect(result.isError).toBeFalsy()
    expect(result.summary).toBe('Added 2 object(s)')
    value(await agent.endRun({ runId: 'r1' }))
    for (let i = 0; i < 3; i++) await tick()
    flushSync()
    // the outliner shows what the agent added
    expect(host.querySelectorAll('[role="treeitem"]')).toHaveLength(2)
    expect(doc.describe().map((node) => node.name)).toEqual(['Box', 'Ball'])

    // the editor's own Undo takes the whole batch back in one step
    expect(await handle!.undo!()).toBe(true)
    expect(doc.describe()).toEqual([])
    expect(doc.canUndo).toBe(false)
    // and the run can no longer be undone from the dock
    expect(value(await agent.undoRun({ runId: 'r1' }))).not.toBe('undone')
  })

  it('searches the model library and renders a picture into a new background tab', async () => {
    await open('session-3')
    const agent = handle!.agent!
    const { manifest } = value(await agent.inspect({}))
    const tool = (suffix: string) => manifest.tools.find((t) => t.name.endsWith(suffix))!.name
    value(await agent.beginRun({ runId: 'r2', attachmentIds: [] }))
    const call = async (name: string, input: Record<string, unknown>) =>
      value(await agent.execute({ runId: 'r2', call: { id: name, name, input } }))
    const found = await call(tool('_library_search'), { query: 'chair', limit: 3 })
    expect(found.isError).toBeFalsy()
    const hits = (JSON.parse(found.output) as { results: { id: string; category: string }[] })
      .results
    expect(hits.length).toBeGreaterThan(0)
    const rendered = await call(tool('_render'), { width: 640, height: 480 })
    expect(rendered.isError).toBeFalsy()
    expect(rendered.output).toBe('Rendered a 640 × 480 PNG and opened it in a new tab')
    expect(openNew).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Untitled.png', mimeType: 'image/png' }),
      { background: true },
    )
    // the renderer's picture is the file the new tab gets, drawn from the editor's scene
    expect(openNew.mock.calls.at(-1)![0].bytes).toEqual(new Uint8Array([1]))
    expect(drawn.sources.at(-1)!.root).toBe(doc.root)
  })
})

// second review of names first: the agent finds a model by the editor's language
describe("the agent's model library", () => {
  it("searches the names of the editor's language now", async () => {
    const { ownLibrary } = await import('../src/agent')
    let lang = 'fr'
    const library = ownLibrary(() => lang)
    expect((await library.search('Bol en grès', { limit: 1 }))[0]).toMatchObject({
      id: 'gladoffice-originals-stoneware-bowl',
      name: 'Bol en grès',
    })
    lang = 'en'
    expect((await library.search('Stoneware bowl', { limit: 1 }))[0]?.name).toBe('Stoneware bowl')
  })

  it("a model's download ends with the run that asked for it", async () => {
    const { ownLibrary } = await import('../src/agent')
    const download = vi.fn(async (_url: string, _options?: RequestInit) => new Response('glb'))
    vi.stubGlobal('fetch', download)
    const { signal } = new AbortController()
    await ownLibrary(() => 'en').bytes('gladoffice-originals-stoneware-bowl', signal)
    vi.unstubAllGlobals()
    expect(download.mock.lastCall?.[1]?.signal).toBe(signal)
  })
})
