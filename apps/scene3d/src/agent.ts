// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's agent surface (docs/spec/scene3d.md, AI and outside agents). `mountEditor`
 * returns it as `EditorHandle.agent` for a mount with an agent session. Core's `./agent`
 * (catalog, guide, surface) is not in the editor's first open: it loads on the dock's first
 * call, and the surface is created then. Every call after that goes to it.
 */
import type { AgentSurface, OfficeFile } from '@gladoffice/platform'
import {
  coreDoc,
  loadAgent,
  loadRender,
  type ModelLibrary,
  type ModelLibraryHit,
  type RenderRequest,
  type SceneAgentHooks,
  type SceneDocLike,
} from './core'

export interface EditorAgent extends AgentSurface {
  dispose(): void
}

type Surface = Awaited<ReturnType<typeof create>>
const create = async (doc: SceneDocLike, hooks: SceneAgentHooks) =>
  (await loadAgent()).createSceneAgentSurface(coreDoc(doc), hooks)

export function editorAgent(doc: SceneDocLike, hooks: SceneAgentHooks): EditorAgent {
  let surface: Promise<Surface> | undefined
  let disposed = false
  const ready = () =>
    (surface ??= create(doc, hooks).then((created) => {
      if (disposed) created.dispose()
      return created
    }))
  return {
    inspect: async (request) => (await ready()).inspect(request),
    beginRun: async (request) => (await ready()).beginRun(request),
    execute: async (request, options) => (await ready()).execute(request, options),
    endRun: async (request) => (await ready()).endRun(request),
    undoRun: async (request) => (await ready()).undoRun(request),
    async assess(request) {
      const created = await ready()
      return created.assess ? created.assess(request) : { ok: true, value: null }
    },
    async verifyResponse(request) {
      const created = await ready()
      return created.verifyResponse ? created.verifyResponse(request) : { ok: true, value: null }
    },
    dispose() {
      disposed = true
      void surface?.then(
        (created) => created.dispose(),
        () => {},
      )
    },
  }
}

/**
 * The model library for the agent's search and its `add` of a library model: the catalogue
 * and the GLBs come from our own host (`modelUrl` of `@gladoffice/model-library`), each
 * loaded on use.
 */
export const ownLibrary: ModelLibrary = {
  async search(query, options = {}) {
    const { loadCatalogue, search, MODEL_CATEGORIES } = await import('@gladoffice/model-library')
    const category = options.category as (typeof MODEL_CATEGORIES)[number] | undefined
    if (category !== undefined && !MODEL_CATEGORIES.includes(category))
      throw new Error(`no category "${category}"; the categories: ${MODEL_CATEGORIES.join(', ')}`)
    const found = search(await loadCatalogue(), { query, ...(category ? { category } : {}) })
    return found.slice(0, options.limit ?? 20).map((entry): ModelLibraryHit => ({
      id: entry.id,
      name: entry.name,
      category: entry.category,
      size: entry.size,
      triangles: entry.triangles,
    }))
  },
  async bytes(id) {
    const { loadCatalogue, modelUrl } = await import('@gladoffice/model-library')
    const entry = (await loadCatalogue()).models.find((model) => model.id === id)
    if (!entry) throw new Error(`no library model "${id}": find one with model3d_library_search`)
    const response = await fetch(modelUrl(entry))
    if (!response.ok) throw new Error(`the library file of "${id}" could not be loaded`)
    return new Uint8Array(await response.arrayBuffer())
  },
}

/**
 * The agent's render tool: a picture of the scene as the Render picture dialog draws it
 * (`renderPicture` of `./render`, loaded on use), opened as a new background tab.
 */
export function agentRender(
  source: () => Parameters<Awaited<ReturnType<typeof loadRender>>['renderPicture']>[0],
  title: () => string,
  open: (file: OfficeFile) => void,
): (request: RenderRequest) => Promise<string> {
  return async ({ width, height, format, transparent }) => {
    const { renderPicture } = await loadRender()
    const picture = await renderPicture(source(), {
      width,
      height,
      format,
      ...(transparent ? { background: 'transparent' as const } : {}),
    })
    open({
      id: crypto.randomUUID(),
      name: `${title()}.${picture.extension}`,
      bytes: picture.bytes,
      mimeType: picture.mimeType,
      lastModified: Date.now(),
    })
    return `Rendered a ${picture.width} × ${picture.height} ${picture.extension.toUpperCase()} and opened it in a new tab`
  }
}
