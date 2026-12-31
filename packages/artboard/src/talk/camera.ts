// SPDX-License-Identifier: Apache-2.0
// The presenter's camera picture in a recorded talk (docs/spec/editors/design-slide-tools.md,
// Record a talk, Camera picture): what is recorded, and where it stands on a slide.
import type { ArtboardDocument } from '../types'
import type { TalkCameraLook, TalkRecording } from '../types-show'

/** a corner's worth of picture, small enough to keep in the presentation */
export const CAMERA_VIDEO: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24, max: 30 },
}
export const CAMERA_BITS = 500_000
/** what a minute of it adds, in MB as shown */
export const CAMERA_MB_A_MINUTE = 4
/** bytes of picture a talk keeps: about 50 minutes */
export const CAMERA_MAX_BYTES = 200 * 1024 * 1024

/** how it stands when the file says nothing */
export const CAMERA_LOOK = { corner: 'bottom-right', size: 'medium', shape: 'rectangle' } as const

/** the picture's width as a share of the slide's, its distance from the edges too */
const WIDTH = { small: 0.15, medium: 0.22, large: 0.3 }
const MARGIN = 0.02

/** the picture's box on a slide of this size */
export function cameraBox(look: TalkCameraLook, slide: { width: number; height: number }) {
  const { corner, size, shape } = { ...CAMERA_LOOK, ...look }
  const wide = Math.round(WIDTH[size] * slide.width)
  const width = shape === 'round' ? Math.round(wide * 0.75) : wide
  const height = shape === 'round' ? width : Math.round((wide * 9) / 16)
  const margin = Math.round(MARGIN * slide.width)
  return {
    x: corner.endsWith('left') ? margin : slide.width - margin - width,
    y: corner.startsWith('top') ? margin : slide.height - margin - height,
    width,
    height,
  }
}

/** changes how the picture is shown; a value at its default is left out, as the file writes it */
export function setCameraLook(
  camera: NonNullable<TalkRecording['camera']>,
  look: Readonly<TalkCameraLook>,
): void {
  for (const key of ['corner', 'size', 'shape'] as const) {
    if (look[key] === undefined) continue
    if (look[key] === CAMERA_LOOK[key]) delete camera[key]
    else Object.assign(camera, { [key]: look[key] })
  }
}

/** the slides shown without the picture, as page ids */
export function setCameraHidden(
  { recording }: Pick<ArtboardDocument, 'recording'>,
  pages: readonly string[],
): void {
  const camera = recording!.camera!
  if (pages.length) camera.hidden = [...pages]
  else delete camera.hidden
}

/** the bytes a recording's sound and picture take in the file */
export const recordingBytes = ({ voice = [], camera }: TalkRecording): number =>
  [...voice, ...(camera?.clips ?? [])].reduce(
    (sum, { src }) => sum + Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4),
    0,
  )

/** what the assistant and the command line read of a recording */
export const recordingSummary = (
  doc: ArtboardDocument,
  { duration, slides, camera }: TalkRecording,
) => {
  if (!camera) return { duration, slides: slides.length }
  const { corner, size, shape, hidden = [] } = camera
  const without = hidden.map((id) => doc.pages.findIndex((page) => page.id === id))
  return {
    duration,
    slides: slides.length,
    camera: {
      ...CAMERA_LOOK,
      ...(corner && { corner }),
      ...(size && { size }),
      ...(shape && { shape }),
      hidden: without.filter((index) => index >= 0),
    },
  }
}
