import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project, SceneNode } from '../model/types'
import { deserializeProject, serializeProject } from '../io/project-file'
import { useDocumentStore } from '../store/document'
import { useSelectionStore } from '../store/selection'

export const AUTOSAVE_KEY = 'svgmotion.autosave'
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
  const project = useDocumentStore((state) => state.project)
  const initialProject = useRef(project)
  const [candidate, setCandidate] = useState<Project | null>(() => readRestoreCandidate(initialProject.current))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Project | null>(null)
  const latestProject = useRef(project)
  const candidateRef = useRef(candidate)
  latestProject.current = project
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

  useEffect(() => {
    if (!candidate) scheduleSave(project)
  }, [candidate, project, scheduleSave])

  useEffect(() => {
    const flush = () => {
      if (!candidateRef.current) writeProject(latestProject.current)
    }
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      if (timer.current !== null) {
        clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [writeProject])

  const restore = useCallback(() => {
    if (!candidate) return
    useDocumentStore.getState().replaceProject(candidate, true)
    useSelectionStore.getState().clear()
    setCandidate(null)
  }, [candidate])

  const discard = useCallback(() => {
    try {
      localStorage.removeItem(AUTOSAVE_KEY)
    } catch {
      // Treat an unavailable storage area as already discarded.
    }
    setCandidate(null)
  }, [])

  return { restoreAvailable: candidate !== null, restore, discard }
}
