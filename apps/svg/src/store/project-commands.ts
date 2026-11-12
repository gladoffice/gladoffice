// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Command } from './commands'

type TimingPatch = Partial<Pick<Project, 'fps' | 'duration'>>

export function SetProjectTimingCommand(patch: TimingPatch): Command {
  const fps =
    patch.fps === undefined ? undefined : Math.min(240, Math.max(1, Math.round(patch.fps)))
  const duration =
    patch.duration === undefined ? undefined : Math.max(1, Math.round(patch.duration))
  return {
    label:
      fps !== undefined && duration !== undefined
        ? 'Change animation timing'
        : fps !== undefined
          ? 'Change frame rate'
          : 'Change duration',
    apply(project) {
      const nextFps = fps ?? project.fps
      const nextDuration = duration ?? project.duration
      if (nextFps === project.fps && nextDuration === project.duration) return project
      return { ...project, fps: nextFps, duration: nextDuration }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
