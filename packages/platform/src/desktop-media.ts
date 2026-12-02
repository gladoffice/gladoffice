// SPDX-License-Identifier: Apache-2.0
/**
 * What the Linux desktop app needs to write MP4 and play H.264 clips (docs/spec/desktop.md,
 * Linux media): WebKitGTK encodes and decodes through the system's GStreamer, and a stock
 * desktop has no H.264 or AAC element until the distribution's "bad" plugins are installed.
 * The notices name the install command for the distribution the app runs on (os-release,
 * read by the app's `linux_distro` command). Elsewhere (a browser, Windows, the mobile app)
 * nothing here applies and the notices keep their browser wording.
 */
import { invoke, isTauri, isTauriFrame, isTauriMobile } from './tauri'

/** the distribution families whose install command the notices name */
export type DistroFamily = 'debian' | 'fedora' | 'arch' | 'suse'

/**
 * The install command per family. Debian and Ubuntu measured (2026-12-02: openh264enc,
 * voaacenc, openh264dec); the others from their package lists, not run on those systems.
 */
export const GSTREAMER_INSTALL: Record<DistroFamily, string> = {
  debian: 'sudo apt install gstreamer1.0-plugins-bad',
  fedora: 'sudo dnf install gstreamer1-plugins-bad-free gstreamer1-plugin-openh264',
  arch: 'sudo pacman -S gst-plugins-bad',
  suse: 'sudo zypper install gstreamer-plugins-bad',
}

/** the family of an os-release `ID` and `ID_LIKE` list (`['linuxmint', 'ubuntu', 'debian']`) */
export function distroFamily(ids: readonly string[]): DistroFamily | null {
  for (const id of ids) {
    if (id === 'debian' || id === 'ubuntu') return 'debian'
    if (id === 'fedora' || id === 'rhel' || id === 'centos') return 'fedora'
    if (id === 'arch') return 'arch'
    if (id === 'suse' || id.startsWith('opensuse')) return 'suse'
  }
  return null
}

/** what a Linux desktop notice tells: the command to run, or null for the generic advice */
export interface MediaHelp {
  command: string | null
}

interface MediaHelpEnv {
  /** the desktop app (its shell or an editor frame), not the mobile app */
  desktop: boolean
  userAgent: string
  /** os-release's ids (the `linux_distro` command) */
  distro: () => Promise<string[]>
}

const defaultEnv = (): MediaHelpEnv => ({
  desktop: (isTauri() || isTauriFrame()) && !isTauriMobile(),
  userAgent: globalThis.navigator?.userAgent ?? '',
  distro: () => invoke<string[]>('linux_distro'),
})

let asked: Promise<MediaHelp | null> | null = null

/**
 * The install help for the Linux desktop app; null anywhere else. Asked once (the given
 * `env` is the tests'); an app too old for `linux_distro` gets the generic advice.
 */
export function linuxMediaHelp(env?: MediaHelpEnv): Promise<MediaHelp | null> {
  if (!env && asked) return asked
  const e = env ?? defaultEnv()
  const linux = /\bLinux\b/.test(e.userAgent) && !/\bAndroid\b/.test(e.userAgent)
  const help: Promise<MediaHelp | null> =
    !e.desktop || !linux
      ? Promise.resolve(null)
      : e.distro().then(
          (ids) => {
            const family = distroFamily(Array.isArray(ids) ? ids : [])
            return { command: family ? GSTREAMER_INSTALL[family] : null }
          },
          () => ({ command: null }),
        )
  if (!env) asked = help
  return help
}
