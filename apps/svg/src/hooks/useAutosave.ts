import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project, SceneNode } from '../model/types'
import { deserializeProject, serializeProject } from '../io/project-file'
import { useDocumentStore } from '../store/document'
import { defaultModeForProject, enterMode } from '../store/mode'
import { useSelectionStore } from '../store/selection'
import { migrateLegacyStorageKey } from '../utils/legacy-storage'

export const AUTOSAVE_KEY = 'svg-editor.autosave'
/** Pre-rename key; read once so an existing install keeps its autosave. */
export const LEGACY_AUTOSAVE_KEY = 'svgmotion.autosave'
const AUTOSAVE_INTERVAL_MS = 2000

interface AutosaveControls {
  restoreAvailable: boolean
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
  migrateLegacyStorageKey(AUTOSAVE_KEY, LEGACY_AUTOSAVE_KEY)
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
  const initialProject = useRef(useDocumentStore.getState().project)
  const baselineRevision = useRef(useDocumentStore.getState().commandRevision)
  const [candidate, setCandidate] = useState<Project | null>(() => readRestoreCandidate(initialProject.current))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Project | null>(null)
  const modifiedSinceLoad = useRef(false)
  const candidateRef = useRef(candidate)
  candidateRef.current = candidate

  const writeProject = useCallback((nextProject: Project) => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, serializeProject(nextProject))
    } catch {
      // Storage can be unavailable in private or quota-constrained browser sessions.
    }
  }, [])

  const scheduleSave = useCallback((nextProject: Project) => {
    pending.current = nextProject
    if (timer.current !== null) return
    timer.current = setTimeout(() => {
      timer.current = null
      const latest = pending.current
      pending.current = null
      if (!latest) return
      writeProject(latest)
    }, AUTOSAVE_INTERVAL_MS)
  }, [writeProject])

  const flushPending = useCallback(() => {
    if (!modifiedSinceLoad.current) return
    const latest = pending.current
    if (!latest) return
    pending.current = null
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    writeProject(latest)
  }, [writeProject])

  useEffect(() => {
    const unsubscribe = useDocumentStore.subscribe((state) => {
      if (state.commandRevision === baselineRevision.current) return
      modifiedSinceLoad.current = true
      if (candidateRef.current !== null) {
        candidateRef.current = null
        setCandidate(null)
      }
      scheduleSave(state.project)
    })
    window.addEventListener('beforeunload', flushPending)
    window.addEventListener('pagehide', flushPending)
    return () => {
      unsubscribe()
      window.removeEventListener('beforeunload', flushPending)
      window.removeEventListener('pagehide', flushPending)
      if (timer.current !== null) {
        clearTimeout(timer.current)
        timer.current = null
      }
      pending.current = null
    }
  }, [flushPending, scheduleSave])

  const restore = useCallback(() => {
    const nextProject = candidateRef.current
    if (!nextProject) return
    baselineRevision.current = useDocumentStore.getState().commandRevision
    modifiedSinceLoad.current = false
    candidateRef.current = null
    useDocumentStore.getState().replaceProject(nextProject, true)
    useSelectionStore.getState().clear()
    enterMode(defaultModeForProject(nextProject))
    setCandidate(null)
  }, [])

  const discard = useCallback(() => {
    try {
      localStorage.removeItem(AUTOSAVE_KEY)
    } catch {
      // Treat an unavailable storage area as already discarded.
    }
    candidateRef.current = null
    setCandidate(null)
  }, [])

  return { restoreAvailable: candidate !== null, restore, discard }
}
