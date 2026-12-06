// SPDX-License-Identifier: Apache-2.0
// The dedicated commands that make finished files (docs/spec/conversions.md, Export front
// door): data only, read by `export`, `guide export` and convert's refusals.
import { FEATURE_SVG, type FeatureSwitch } from '@gladoffice/platform/features'
import { AUDIO_SOURCES, AUDIO_TARGETS } from './audio-routes'
import { MUSIC_TARGETS } from './music-routes'

export interface DedicatedCommand {
  /** the command line's words: `music render` */
  command: string
  /** the MCP tool (`export` runs the command where no tool of its own does) */
  tool: string
  sources: readonly string[]
  targets: readonly string[]
  /** what the output is when it is not one file of the format */
  note?: string
  /** the output extension when it is not the format's name */
  ext?: Readonly<Record<string, string>>
  /** `render`: a folder, not a file */
  folder?: boolean
  /** the command's own options `export` passes through */
  options: readonly string[]
  /** registered only with this build switch on */
  feature?: FeatureSwitch
}

const ALL: readonly DedicatedCommand[] = [
  {
    command: 'render',
    tool: 'render',
    sources: ['pdf', 'pptx', 'pptm', 'ppsx', 'potx', 'glad', 'docx', 'xlsx'],
    targets: ['png'],
    note: 'one PNG per page, in a folder',
    folder: true,
    options: ['page', 'time', 'scale', 'grid', 'cols', 'tile', 'rulers', 'ruler-grid', 'password'],
  },
  {
    command: 'music render',
    tool: 'music_render',
    sources: ['gladmusic'],
    targets: MUSIC_TARGETS,
    options: ['bits', 'start', 'end', 'no-accompaniment'],
  },
  {
    command: 'audio render',
    tool: 'audio_render',
    sources: AUDIO_SOURCES,
    targets: AUDIO_TARGETS,
    options: ['bits', 'bitrate'],
  },
  {
    command: 'svg export',
    tool: 'export',
    sources: ['svg'],
    targets: ['png', 'webp', 'lottie', 'dotlottie'],
    ext: { lottie: 'json', dotlottie: 'lottie' },
    options: ['time', 'width', 'height', 'scale', 'background', 'max-bytes'],
    feature: 'svg',
  },
]

/** the dedicated commands this build registers */
export const DEDICATED: readonly DedicatedCommand[] = ALL.filter(
  (d) => d.feature !== 'svg' || FEATURE_SVG,
)

/** the dedicated commands that make `.from` → `to` */
export function dedicatedFor(from: string, to: string): DedicatedCommand[] {
  return DEDICATED.filter((d) => d.sources.includes(from) && d.targets.includes(to))
}
