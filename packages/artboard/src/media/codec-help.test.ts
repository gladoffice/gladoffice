// SPDX-License-Identifier: Apache-2.0
// A clip that cannot be played is refused with a clear reason (docs/spec/video.md, 11, Clips
// from outside; docs/spec/desktop.md, Linux media).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { codecHelpAction, codecHelpText, mediaRefusal } from './codec-help'

const copied = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/platform/error-report', async (load) => ({
  ...(await load<typeof import('@gladoffice/platform/error-report')>()),
  copyText: async (text: string) => void copied.push(text),
}))

const PACMAN = { command: 'sudo pacman -S gst-plugins-bad', aac: true }
const DNF = {
  command: 'sudo dnf install gstreamer1-plugins-bad-free gstreamer1-plugin-openh264',
  aac: false,
}
const H264 = { video: 'avc', audio: 'aac' }
const REPO = join(__dirname, '../../../..')
/** a 1 s 160 x 120 H.264 clip with an AAC track (the conversion matrix's own) */
const clipFile = () =>
  new File(
    [readFileSync(join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4'))],
    'clip.mp4',
    { type: 'video/mp4' },
  )

describe('mediaRefusal', () => {
  it('a video this browser cannot play says so', async () => {
    expect((await mediaRefusal({ name: 'clip.mp4' }, true, null)).text).toBe(
      'Could not add clip.mp4: this browser cannot play its video.',
    )
  })

  it('the Linux desktop app adds the install command for an H.264 clip, with Copy command', async () => {
    const out = await mediaRefusal({ name: 'clip.mp4' }, true, PACMAN, H264)
    expect(out.text).toBe(
      'Could not add clip.mp4: GladOffice cannot play its video on this computer yet. To add MP4 (H.264 and AAC), run sudo pacman -S gst-plugins-bad in a terminal, then restart GladOffice.',
    )
    expect(codecHelpAction(out.help)?.label).toBe('Copy command')
    expect(codecHelpAction({ command: null, aac: true })).toBeUndefined()
  })

  it('reads the codecs from the file itself and Copy command copies the command', async () => {
    copied.length = 0
    // the real container probe, nothing given by the test
    const out = await mediaRefusal(clipFile(), true, PACMAN)
    expect(out.help).toBe(PACMAN)
    codecHelpAction(out.help)!.onClick()
    await vi.waitFor(() => expect(copied).toEqual([PACMAN.command]))
  })

  it('an AAC sound does not bring the advice when the picture is another codec', async () => {
    const out = await mediaRefusal({ name: 'a.mov' }, true, PACMAN, {
      video: 'prores',
      audio: 'aac',
    })
    expect(out.text).toBe('Could not add a.mov: GladOffice cannot play its video on this computer.')
    expect(out.help).toBeNull()
  })

  it('AV1, HEVC, ProRes and unreadable containers get no install advice', async () => {
    for (const codecs of [
      { video: 'av1', audio: 'opus' },
      { video: 'hevc', audio: null },
      { video: 'prores', audio: 'pcm-s16' },
      null,
    ]) {
      const out = await mediaRefusal({ name: 'clip.mov' }, true, PACMAN, codecs)
      expect(out.text).toBe(
        'Could not add clip.mov: GladOffice cannot play its video on this computer.',
      )
      expect(out.help).toBeNull()
    }
  })

  it('an AppImage refuses an H.264 clip without install advice', async () => {
    // its own GStreamer has no H.264 decoder, and the system's plugins are never loaded
    const out = await mediaRefusal(
      { name: 'clip.mp4' },
      true,
      { command: null, aac: true, appimage: true },
      H264,
    )
    expect(out.text).toBe(
      'Could not add clip.mp4: GladOffice cannot play its video on this computer.',
    )
    expect(out.help).toBeNull()
  })

  it('a file that is not a video keeps Could not import', async () => {
    expect((await mediaRefusal({ name: 'song.mp3' }, false, null)).text).toBe(
      'Could not import song.mp3',
    )
  })
})

describe('codecHelpText', () => {
  it('advice that brings no AAC names H.264 only', () => {
    expect(codecHelpText(DNF)).toBe(
      `To add H.264 video, run ${DNF.command} in a terminal, then restart GladOffice.`,
    )
    expect(codecHelpText({ command: null, aac: false })).toBe(
      'To add H.264 video, install your distribution’s GStreamer “bad” plugins, then restart GladOffice.',
    )
  })
})
