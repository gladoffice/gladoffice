// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Command } from './commands'

type TimingPatch = Partial<Pick<Project, 'fps' | 'duration' | 'loop'>>

export function SetProjectTimingCommand(patch: TimingPatch): Command {
  const fps =
    patch.fps === undefined ? undefined : Math.min(240, Math.max(1, Math.round(patch.fps)))
  const duration =
    patch.duration === undefined ? undefined : Math.max(1, Math.round(patch.duration))
  const { loop } = patch
  return {
    label:
      fps !== undefined && duration !== undefined
        ? 'Change animation timing'
        : fps !== undefined
          ? 'Change frame rate'
          : duration !== undefined
            ? 'Change duration'
            : 'Change loop',
    apply(project) {
      const nextFps = fps ?? project.fps
      const nextDuration = duration ?? project.duration
      const loops = loop ?? project.loop !== false
      if (
        nextFps === project.fps &&
        nextDuration === project.duration &&
        loops === (project.loop !== false)
      )
        return project
      // a looping document leaves the field out, as files before the setting
      const { loop: _old, ...rest } = project
      return { ...rest, fps: nextFps, duration: nextDuration, ...(loops ? {} : { loop: false }) }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

type ArtboardPatch = Partial<Pick<Project, 'width' | 'height' | 'background'>>

/**
 * The artboard's size and background (docs/spec/svg-editor.md, Artboard settings), as the
 * agent's `setArtboard` op does; a size is at least 1 px.
 */
export function SetArtboardCommand(patch: ArtboardPatch, mergeKey?: string): Command {
  const width = patch.width === undefined ? undefined : Math.max(1, patch.width)
  const height = patch.height === undefined ? undefined : Math.max(1, patch.height)
  return {
    label: patch.background !== undefined ? 'Change artboard background' : 'Resize artboard',
    mergeKey,
    apply(project) {
      const next = {
        width: width ?? project.width,
        height: height ?? project.height,
        background: patch.background ?? project.background,
      }
      if (
        next.width === project.width &&
        next.height === project.height &&
        next.background === project.background
      )
        return project
      return { ...project, ...next }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
