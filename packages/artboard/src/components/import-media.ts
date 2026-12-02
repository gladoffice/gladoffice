// SPDX-License-Identifier: Apache-2.0
// A video or audio file added by the user (Uploads, Elements, a drop, a paste, an empty
// frame), with its refusal told (docs/spec/video.md, 11, Clips from outside; desktop.md,
// Linux media).
import { t } from '../i18n'
import { mediaFromFile, mediaTypeOf } from '../media/import'
import type { MediaElement } from '../types'
import { errorToast, toast } from './overlays.svelte'

/**
 * A media file the browser could not read: a video that cannot be played says so, in the
 * Linux desktop app with the install advice and Copy command where the advice helps. A
 * refusal, not an error: a plain toast. The advice and the codec probe load only here.
 */
export async function refuseMedia(file: File, video: boolean): Promise<void> {
  const { codecHelpAction, mediaRefusal } = await import('../media/codec-help')
  const { text, help } = await mediaRefusal(file, video)
  const action = codecHelpAction(help)
  toast(text, { ...(help ? { duration: 15000 } : {}), ...(action ? { action } : {}) })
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
  if (!media) void refuseMedia(file, mediaTypeOf(file)?.kind === 'video')
  return media
}
