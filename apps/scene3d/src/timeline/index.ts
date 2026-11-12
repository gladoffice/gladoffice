// SPDX-License-Identifier: Apache-2.0
/**
 * The animation timeline (docs/spec/scene3d.md, Phase 2: animation › Timeline). The editor
 * loads this module with `import()` when the timeline is first opened, so neither it nor
 * the player is in the editor's first open, and mounts the panel under the viewport.
 */
import { mount, unmount } from 'svelte'
import type { SceneDoc } from '@gladoffice/scene3d-core/doc'
import type { Player } from '@gladoffice/scene3d-core/anim'
import { TimelineState } from './model.svelte'
import type { TimelineStrings } from './strings.en'
import Timeline from './Timeline.svelte'

export { TimelineState, type KeyRef, type Row, type TimelineHost } from './model.svelte'
export { timelineStrings, type TimelineStrings } from './strings.en'

export interface TimelineOptions {
  /** the element the panel fills */
  target: HTMLElement
  strings: TimelineStrings
  lang: string
  doc: SceneDoc
  /** the selected node ids, read when a key is set */
  selection: () => string[]
  /** after every pose, with the playhead's time */
  onTime?: (time: number) => void
  /** the scene was posed (scrubbing, playing, a frame step): the view should draw again */
  onPose?: () => void
  /** drives the player while playing; `animationFrames` by default */
  frames?: (player: Player) => () => void
}

export interface TimelineHandle {
  state: TimelineState
  /** a language switch: the strings and the language for numbers */
  setStrings(strings: TimelineStrings, lang: string): void
  dispose(): void
}

export function mountTimeline(options: TimelineOptions): TimelineHandle {
  const state = new TimelineState({
    doc: options.doc,
    selection: options.selection,
    onTime: options.onTime,
    onPose: options.onPose,
    frames: options.frames,
  })
  state.strings = options.strings
  state.lang = options.lang
  const component = mount(Timeline, { target: options.target, props: { timeline: state } })
  let live = true
  return {
    state,
    setStrings(strings, lang) {
      state.strings = strings
      state.lang = lang
    },
    dispose() {
      if (!live) return
      live = false
      void unmount(component)
      state.dispose()
    },
  }
}
