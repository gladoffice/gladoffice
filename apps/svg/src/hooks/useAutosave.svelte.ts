import { on } from 'svelte/events'
import type { Project, SceneNode } from '../model/types'
import { deserializeProject, serializeProject } from '../io/project-file'
import { useDocumentStore } from '../store/document'
import { defaultModeForProject, enterMode } from '../store/mode'
import { useSelectionStore } from '../store/selection'

export const AUTOSAVE_KEY = 'svg-editor.autosave'
const AUTOSAVE_INTERVAL_MS = 2000

interface AutosaveControls {
  readonly restoreAvailable: boolean
  restore(): void
  discard(): void
}

function nodeFingerprint(project: Project, id: string, ancestors: Set<string>): unknown {
  const node = project.nodes[id]
  if (!node || ancestors.has(id)) return null
  const nextAncestors = new Set(ancestors).add(id)
  const { id: _id, ...withoutId } = node
  if (node.type !== 'group') return withoutId
  const { children: _children, ...group } = withoutId as Omit<Extract<SceneNode, { type: 'group' }>, 'id'>
  return {
    ...group,
    children: node.children.map((childId) => nodeFingerprint(project, childId, nextAncestors)),
  }
}

function projectFingerprint(project: Project): string {
  return JSON.stringify({
    name: project.name,
    width: project.width,
    height: project.height,
    background: project.background,
    fps: project.fps,
    duration: project.duration,
    nodeCount: Object.keys(project.nodes).length,
    roots: project.rootIds.map((id) => nodeFingerprint(project, id, new Set())),
    tracks: project.tracks.map(({ id: _id, nodeId, keyframes, ...track }) => ({
      ...track,
      node: project.nodes[nodeId]?.name ?? null,
      keyframes: keyframes.map(({ id: _keyframeId, ...keyframe }) => keyframe),
    })),
  })
}

function readRestoreCandidate(defaultProject: Project): Project | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY)
    if (!raw) return null
    const { project } = deserializeProject(raw)
    return projectFingerprint(project) === projectFingerprint(defaultProject) ? null : project
  } catch {
    try {
      localStorage.removeItem(AUTOSAVE_KEY)
    } catch {
      // An unavailable storage area has nothing recoverable to offer.
    }
    return null
  }
}

export function useAutosave(): AutosaveControls {
  const initialProject = useDocumentStore.getState().project
  let baselineRevision = useDocumentStore.getState().commandRevision
  let candidate = $state.raw(readRestoreCandidate(initialProject))
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: Project | null = null
  let modifiedSinceLoad = false

  function writeProject(nextProject: Project) {
    try {
      localStorage.setItem(AUTOSAVE_KEY, serializeProject(nextProject))
    } catch {
      // Storage can be unavailable in private or quota-constrained browser sessions.
    }
  }

  function scheduleSave(nextProject: Project) {
    pending = nextProject
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      const latest = pending
      pending = null
      if (!latest) return
      writeProject(latest)
    }, AUTOSAVE_INTERVAL_MS)
  }

  function flushPending() {
    if (!modifiedSinceLoad) return
    const latest = pending
    if (!latest) return
    pending = null
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    writeProject(latest)
  }

  $effect(() => {
    const unsubscribe = useDocumentStore.subscribe((state) => {
      if (state.commandRevision === baselineRevision) return
      modifiedSinceLoad = true
      candidate = null
      scheduleSave(state.project)
    })
    const offBeforeUnload = on(window, 'beforeunload', flushPending)
    const offPageHide = on(window, 'pagehide', flushPending)
    return () => {
      unsubscribe()
      offBeforeUnload()
      offPageHide()
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      pending = null
    }
  })

  return {
    get restoreAvailable() {
      return candidate !== null
    },
    restore() {
      const nextProject = candidate
      if (!nextProject) return
      baselineRevision = useDocumentStore.getState().commandRevision
      modifiedSinceLoad = false
      candidate = null
      useDocumentStore.getState().replaceProject(nextProject, true)
      useSelectionStore.getState().clear()
      enterMode(defaultModeForProject(nextProject))
    },
    discard() {
      try {
        localStorage.removeItem(AUTOSAVE_KEY)
      } catch {
        // Treat an unavailable storage area as already discarded.
      }
      candidate = null
    },
  }
}
