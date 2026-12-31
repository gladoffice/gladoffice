// SPDX-License-Identifier: Apache-2.0
// The camera's picture as an element in a video (docs/spec/editors/design-slide-tools.md, Record a
// talk, Camera picture; docs/spec/video.md, 15).
import { t } from '../i18n'
import { createMedia } from '../media/media'
import type { MediaElement } from '../types'
import type { TalkCameraLook } from '../types-show'
import { cameraBox } from './camera'

export function cameraPicture(
  src: string,
  duration: number,
  look: TalkCameraLook,
  slide: { width: number; height: number },
): MediaElement {
  const box = cameraBox(look, slide)
  return {
    ...createMedia({
      kind: 'video',
      src,
      mimeType: src.slice('data:'.length, src.indexOf(';')),
      name: t('Camera picture'),
      ...box,
    }),
    duration,
    fit: 'cover',
    clipShape:
      look.shape === 'round'
        ? { circle: [50, 50, 50] }
        : { inset: [0, 0, 0, 0], round: Math.round(box.height * 0.08) },
    clip: { muted: true },
  }
}
