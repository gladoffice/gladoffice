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
  // the H.264 elements are a separate package from openSUSE's openh264 repository
  // (codecs.opensuse.org: Tumbleweed and Leap 15.6, 2026-12-03)
  suse: 'sudo zypper install gstreamer-plugins-bad gstreamer-plugin-openh264',
}

/** what the app's `linux_distro` command answers (src-tauri/src/linux_webview.rs) */
export interface LinuxDistro {
  /** the app runs on Linux */
  linux: boolean
  /** os-release `ID` and `ID_LIKE`, lower case */
  ids: string[]
  /** os-release `VARIANT_ID` */
  variant?: string | null
  /** an image-based system (`/run/ostree-booted`) */
  ostree?: boolean
  /** the app runs from an AppImage (`$APPIMAGE`) */
  appimage?: boolean
}

/** image-based Fedora variants, where packages are layered, not installed */
const ATOMIC_VARIANTS = new Set(['silverblue', 'kinoite', 'sericea', 'onyx'])

/**
 * The family whose command a notice names; null for the generic advice: an unknown
 * distribution, RHEL and CentOS (other repositories), an image-based Fedora or SteamOS (no
 * ordinary package install).
 */
export function distroFamily(
  d: Pick<LinuxDistro, 'ids'> & Partial<LinuxDistro>,
): DistroFamily | null {
  if (d.ostree || (d.variant && ATOMIC_VARIANTS.has(d.variant))) return null
  // SteamOS says it is like Arch, but its system is read-only; RHEL and its rebuilds say
  // they are like Fedora, but their repositories have other packages
  if (d.ids.some((id) => id === 'steamos' || id === 'rhel' || id === 'centos')) return null
  for (const id of d.ids) {
    if (id === 'debian' || id === 'ubuntu') return 'debian'
    if (id === 'fedora') return 'fedora'
    if (id === 'arch') return 'arch'
    if (id === 'suse' || id.startsWith('opensuse')) return 'suse'
  }
  return null
}

/** what a Linux desktop notice tells */
export interface MediaHelp {
  /** the command to run; null for the generic advice (no promise of a command) */
  command: string | null
  /**
   * whether the advice brings an AAC encoder: Fedora's packages (and those of the systems
   * built on it) have no voaacenc, so there the advice names H.264 only and the Opus-sound
   * notice gets none (it would send the user round in a loop)
   */
  aac: boolean
}

/** the help for a distribution; null when it is not Linux */
export function mediaHelpFor(d: LinuxDistro): MediaHelp | null {
  if (!d.linux) return null
  // an AppImage's own GStreamer may not load the distribution's plugins: no command promised
  const family = d.appimage ? null : distroFamily(d)
  return {
    command: family ? GSTREAMER_INSTALL[family] : null,
    // a Fedora-based system without a command (Silverblue, RHEL, an AppImage) has no AAC either
    aac: !d.ids.includes('fedora'),
  }
}

interface MediaHelpEnv {
  /** the desktop app (its shell or an editor frame), not the mobile app */
  desktop: boolean
  /** the `linux_distro` command */
  distro: () => Promise<LinuxDistro>
}

const defaultEnv = (): MediaHelpEnv => ({
  desktop: (isTauri() || isTauriFrame()) && !isTauriMobile(),
  distro: () => invoke<LinuxDistro>('linux_distro'),
})

let asked: Promise<MediaHelp | null> | null = null

/**
 * The install help for the Linux desktop app; null anywhere else, and in an app too old
 * to answer `linux_distro`. Asked once (the given `env` is the tests').
 */
export function linuxMediaHelp(env?: MediaHelpEnv): Promise<MediaHelp | null> {
  if (!env && asked) return asked
  const e = env ?? defaultEnv()
  const help: Promise<MediaHelp | null> = !e.desktop
    ? Promise.resolve(null)
    : e.distro().then(
        (d) => (d && typeof d === 'object' && Array.isArray(d.ids) ? mediaHelpFor(d) : null),
        () => null,
      )
  if (!env) asked = help
  return help
}
