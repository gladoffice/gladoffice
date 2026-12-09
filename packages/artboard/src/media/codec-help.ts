// SPDX-License-Identifier: Apache-2.0
// What the Linux desktop app tells when it cannot write MP4 or play a clip (docs/spec/desktop.md,
// Linux media): the command that installs the GStreamer plugins, with Copy command; and the
// refusal of a media file that cannot be added (docs/spec/video.md, 11, Clips from outside).
import { copyText } from '@gladoffice/platform/error-report'
import { linuxMediaHelp, type MediaHelp } from '@gladoffice/platform/desktop-media'
import { t } from '../i18n'
import { probeCodecs } from './probe'

/**
 * the install advice, one sentence; where it brings no AAC encoder (Fedora and the systems
 * built on it) it names H.264 only
 */
export function codecHelpText(help: MediaHelp): string {
  const { command } = help
  if (!help.aac)
    return command
      ? t('To add H.264 video, run {command} in a terminal, then restart GladOffice.', { command })
      : t(
          'To add H.264 video, install your distribution’s GStreamer “bad” plugins, then restart GladOffice.',
        )
  return command
    ? t('To add MP4 (H.264 and AAC), run {command} in a terminal, then restart GladOffice.', {
        command,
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

/** the codecs of a file's tracks (`probeCodecs`); null when its container cannot be read */
type Codecs = { video: string | null; audio: string | null } | null

/**
 * H.264 pictures: what the install advice makes playable. An AAC sound alone does not count:
 * a ProRes or HEVC picture with AAC sound stays unplayable after the install.
 */
const adviceHelps = (codecs: Codecs) => codecs?.video === 'avc'

/**
 * The refusal of a media file the browser could not read: a video says that it cannot be
 * played here; in the Linux desktop app with the install advice when its picture is H.264
 * (what the advice brings), else without (AV1, HEVC, ProRes…: no promise). Anything else
 * "Could not import". `help` and `codecs` are the tests'.
 */
export async function mediaRefusal(
  file: Pick<File, 'name'> & Partial<Blob>,
  video: boolean,
  help?: MediaHelp | null,
  codecs?: Codecs,
): Promise<{ text: string; help: MediaHelp | null }> {
  const name = file.name
  if (!video) return { text: t('Could not import {name}', { name }), help: null }
  const h = help === undefined ? await linuxMediaHelp() : help
  if (!h)
    return {
      text: t('Could not add {name}: this browser cannot play its video.', { name }),
      help: null,
    }
  // an AppImage has no H.264 decoder and never loads the system's (docs/spec/desktop.md):
  // no advice, so nothing to probe
  const c = h.appimage
    ? null
    : codecs !== undefined
      ? codecs
      : file instanceof Blob
        ? await probeCodecs(file)
        : null
  if (!adviceHelps(c))
    return {
      text: t('Could not add {name}: GladOffice cannot play its video on this computer.', { name }),
      help: null,
    }
  return {
    text: `${t('Could not add {name}: GladOffice cannot play its video on this computer yet.', { name })} ${codecHelpText(h)}`,
    help: h,
  }
}
