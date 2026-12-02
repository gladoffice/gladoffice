// SPDX-License-Identifier: Apache-2.0
// A clip that cannot be played is refused with a clear reason (docs/spec/video.md, 11, Clips
// from outside; docs/spec/desktop.md, Linux media).
import { describe, expect, it } from 'vitest'
import { codecHelpAction, mediaRefusal } from './codec-help'

const PACMAN = { command: 'sudo pacman -S gst-plugins-bad', aac: true }
const H264 = { video: 'avc', audio: 'aac' }

describe('mediaRefusal', () => {
  it('a video this browser cannot play says so', async () => {
    expect((await mediaRefusal({ name: 'clip.mp4' }, true, null)).text).toBe(
      'Could not add clip.mp4: this browser cannot play its video.',
    )
  })

  it('the Linux desktop app adds the install command for an H.264 or AAC clip, with Copy command', async () => {
    const out = await mediaRefusal({ name: 'clip.mp4' }, true, PACMAN, H264)
    expect(out.text).toBe(
      'Could not add clip.mp4: GladOffice cannot play its video on this computer yet. To add MP4 (H.264 and AAC), run sudo pacman -S gst-plugins-bad in a terminal, then restart GladOffice.',
    )
    expect(codecHelpAction(out.help)?.label).toBe('Copy command')
    expect(codecHelpAction({ command: null, aac: true })).toBeUndefined()
    // an AAC sound in a clip whose picture is another codec
    expect(
      (await mediaRefusal({ name: 'a.mov' }, true, PACMAN, { video: 'prores', audio: 'aac' })).help,
    ).toBe(PACMAN)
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

  it('a file that is not a video keeps Could not import', async () => {
    expect((await mediaRefusal({ name: 'song.mp3' }, false, null)).text).toBe(
      'Could not import song.mp3',
    )
  })
})
