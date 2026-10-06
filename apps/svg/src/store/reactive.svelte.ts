import type { StoreApi } from 'zustand/vanilla'
import { nodeWithOverrides } from '../engine/apply'
import { sampleProject } from '../engine/sample'
import type { Project } from '../model/types'
import { useDocumentStore } from './document'
import { useModeStore } from './mode'
import { useNodeEditStore } from './node-edit'
import { usePlaybackStore } from './playback'
import { useSelectionStore } from './selection'
import { useTimelineStore } from './timeline'
import { useToastStore } from './toasts'
import { useToolStore } from './tool'
import { useViewportStore } from './viewport'

/**
 * A reactive view of a zustand store. Components read `current.<field>` inside
 * `$derived`, so a change of one field only re-runs what depends on it.
 */
function reactive<T>(store: StoreApi<T>): { readonly current: T } {
  let state = $state.raw(store.getState())
  store.subscribe((next) => { state = next })
  return {
    get current() {
      return state
    },
  }
}

export const documentState = reactive(useDocumentStore)
export const modeState = reactive(useModeStore)
export const nodeEditState = reactive(useNodeEditStore)
export const playbackState = reactive(usePlaybackStore)
export const selectionState = reactive(useSelectionStore)
export const timelineState = reactive(useTimelineStore)
export const toastState = reactive(useToastStore)
export const toolState = reactive(useToolStore)
export const viewportState = reactive(useViewportStore)

const project = $derived(documentState.current.project)
const currentTime = $derived(playbackState.current.currentTime)
const displayProject = $derived.by((): Project => {
  const overrides = sampleProject(project, currentTime)
  if (overrides.size === 0) return project
  return {
    ...project,
    nodes: Object.fromEntries(Object.entries(project.nodes).map(([id, node]) => (
      [id, nodeWithOverrides(node, overrides.get(id))]
    ))),
  }
})

/** The document as it looks at the playhead: every animated property sampled. */
export function getDisplayProject(): Project {
  return displayProject
}
