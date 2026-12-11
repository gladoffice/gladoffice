// SPDX-License-Identifier: Apache-2.0
// A video or audio file added by the user (Uploads, Elements, a drop, a paste, an empty
// frame), with its refusal told (docs/spec/video.md, 11, Clips from outside).
import { t } from '../i18n'
import { mediaFromFile, mediaTypeOf } from '../media/import'
import type { MediaElement } from '../types'
import { errorToast, toast } from './overlays.svelte'

/**
 * A media file the browser could not read: a video says that it cannot be played here,
 * anything else "Could not import". A refusal, not an error: a plain toast.
 */
export function refuseMedia(file: File, video: boolean): void {
  const name = file.name
  toast(
    video
      ? t('Could not add {name}: this browser cannot play its video.', { name })
      : t('Could not import {name}', { name }),
  )
}

/**
 * The media element for `file` (`mediaFromFile`); null after telling why it was not added:
 * a file the browser cannot play is refused (`refuseMedia`), a file that could not be read
 * at all is an error ("Could not import", with the error's details).
 */
export async function importMedia(file: File, pageWidth: number): Promise<MediaElement | null> {
  let media: MediaElement | null
  try {
    media = await mediaFromFile(file, pageWidth)
  } catch (error) {
    errorToast(t('Could not import {name}', { name: file.name }), error)
    return null
  }
  if (!media) refuseMedia(file, mediaTypeOf(file)?.kind === 'video')
  return media
}
