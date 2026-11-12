// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's agent surface (docs/spec/scene3d.md, AI and outside agents). `mountEditor`
 * returns it as `EditorHandle.agent` for a mount with an agent session. Core's `./agent`
 * (catalog, guide, surface) is not in the editor's first open: it loads on the dock's first
 * call, and the surface is created then. Every call after that goes to it.
 */
import type { AgentSurface } from '@gladoffice/platform'
import { coreDoc, loadAgent, type SceneAgentHooks, type SceneDocLike } from './core'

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
