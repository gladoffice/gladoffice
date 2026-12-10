// SPDX-License-Identifier: Apache-2.0
// OpenH264 from Cisco (docs/spec/desktop.md, OpenH264 from Cisco): the desktop app's switch
// that downloads Cisco's binary on Linux, and its H.264 encoder for an MP4 export where the
// webview writes no H.264. The commands live in apps/desktop/src-tauri/src/openh264/.
import { invoke, isTauriDesktop } from './desktop'

/**
 * The text Cisco's licence requires where the user controls the codec (and that the app
 * shows wherever it names it). Never translated.
 */
export const OPENH264_CREDIT = 'OpenH264 Video Codec provided by Cisco Systems, Inc.'

export interface OpenH264Status {
  /** offered on this system: the desktop app on Linux, x86_64 or aarch64 */
  available: boolean
  /** the user turned it on */
  on: boolean
  /** downloaded, checked and loaded */
  ready: boolean
  /** the pinned version */
  version: string
  /** why the last download or load failed */
  error: string | null
}

export interface OpenH264Settings {
  width: number
  height: number
  fps: number
  /** bits per second */
  bitrate: number
}

export interface DesktopOpenH264 {
  status(): Promise<OpenH264Status>
  /** turns it on (or tries again): downloads the pinned file from Cisco when needed */
  enable(): Promise<OpenH264Status>
  /**
   * an export's (or Settings' own) refresh after an update pinned a new version: downloads
   * only where the user's consent is on disk and no failure stands; never gives consent
   */
  refresh(): Promise<OpenH264Status>
  /** turns it off: deletes the downloaded file */
  disable(): Promise<OpenH264Status>
  /** opens an encoder; answers its session */
  start(settings: OpenH264Settings): Promise<number>
  /** one I420 frame in; whether it is a key frame and its access unit (Annex B) out */
  encode(
    session: number,
    i420: Uint8Array,
    key: boolean,
    timestampMs: number,
  ): Promise<{ key: boolean; data: Uint8Array }>
  finish(session: number): Promise<void>
  /** the site's Licences page (`licenses`, `zh/licenses`) at its OpenH264 section, in the system's browser */
  licence(page: string): Promise<void>
}

/** The Tauri desktop app's OpenH264 commands; null in a browser, on Electron (its Chromium
 * encodes H.264) and in the mobile app. */
export function desktopOpenH264(): DesktopOpenH264 | null {
  if (!isTauriDesktop()) return null
  return {
    status: () => invoke<OpenH264Status>('openh264_status', {}),
    enable: () => invoke<OpenH264Status>('openh264_enable', {}),
    refresh: () => invoke<OpenH264Status>('openh264_refresh', {}),
    disable: () => invoke<OpenH264Status>('openh264_disable', {}),
    start: (settings) => invoke<number>('openh264_start', { ...settings }),
    async encode(session, i420, key, timestampMs) {
      // the frame is the raw invoke body: no JSON for megabytes of pixels
      const out = new Uint8Array(
        await invoke<ArrayBuffer>(
          'openh264_encode',
          {
            session: String(session),
            key: key ? '1' : '0',
            timestamp: String(Math.round(timestampMs)),
          },
          i420,
        ),
      )
      return { key: out[0] === 1, data: out.subarray(1) }
    },
    finish: (session) => invoke<void>('openh264_finish', { session }),
    licence: (page) => invoke<void>('openh264_licence', { page }),
  }
}

/**
 * Whether the user turned OpenH264 on and no failure stands: an MP4 can then be written
 * without the webview's VideoEncoder (Batch, the SVG editor's headless export, the AI's
 * export). Only asks; downloads nothing.
 */
export async function openH264On(host = desktopOpenH264()): Promise<boolean> {
  const status = await host?.status().catch(() => null)
  return !!status && status.available && status.on && !status.error
}
