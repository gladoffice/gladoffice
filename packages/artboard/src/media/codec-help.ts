// SPDX-License-Identifier: Apache-2.0
// What the Linux desktop app tells when it cannot write MP4 or play a clip (docs/spec/desktop.md,
// Linux media): the command that installs the GStreamer plugins, with Copy command; and the
// refusal of a media file that cannot be added (docs/spec/video.md, 11, Clips from outside).
import { copyText } from '@gladoffice/platform/error-report'
import { linuxMediaHelp, type MediaHelp } from '@gladoffice/platform/desktop-media'
import { t } from '../i18n'
import { toast } from '../components/overlays.svelte'

/** the install advice, one sentence */
export function codecHelpText(help: MediaHelp): string {
  return help.command
    ? t('To add MP4 (H.264 and AAC), run {command} in a terminal, then restart GladOffice.', {
        command: help.command,
      })
    : t(
        'To add MP4 (H.264 and AAC), install your distribution’s GStreamer “bad” plugins, then restart GladOffice.',
      )
}

/** the toast's Copy command button, when there is a command */
export function codecHelpAction(
  help: MediaHelp | null,
): { label: string; onClick: () => void } | undefined {
  const command = help?.command
  return command ? { label: t('Copy command'), onClick: () => void copyText(command) } : undefined
}

/**
 * The refusal of a media file that could not be added: a video says that it cannot be
 * played here, with the install advice in the Linux desktop app; anything else "Could not
 * import". `help` is the tests'.
 */
export async function mediaRefusal(
  file: Pick<File, 'name'>,
  video: boolean,
  help?: MediaHelp | null,
): Promise<{ text: string; help: MediaHelp | null }> {
  const name = file.name
  if (!video) return { text: t('Could not import {name}', { name }), help: null }
  const h = help === undefined ? await linuxMediaHelp() : help
  if (!h)
    return {
      text: t('Could not add {name}: this browser cannot play its video.', { name }),
      help: null,
    }
  return {
    text: `${t('Could not add {name}: GladOffice cannot play its video on this computer yet.', { name })} ${codecHelpText(h)}`,
    help: h,
  }
}

/** a video file this browser cannot play, met where a throw carries it to `refuseMedia` */
export class UnplayableVideoError extends Error {
  constructor(name: string) {
    super(`${name} is not a video this browser can read`)
    this.name = 'UnplayableVideoError'
  }
}

/** Shows the refusal of `file` (see `mediaRefusal`), with Copy command where it helps. */
export async function refuseMedia(file: Pick<File, 'name'>, video: boolean): Promise<void> {
  const { text, help } = await mediaRefusal(file, video)
  const action = codecHelpAction(help)
  toast(text, { ...(help ? { duration: 15000 } : {}), ...(action ? { action } : {}) })
}
