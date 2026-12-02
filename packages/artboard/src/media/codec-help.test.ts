// SPDX-License-Identifier: Apache-2.0
// A clip that cannot be played is refused with a clear reason (docs/spec/video.md, 11, Clips from outside).
import { describe, expect, it } from 'vitest'
import { codecHelpAction, mediaRefusal } from './codec-help'

describe('mediaRefusal', () => {
  it('a video this browser cannot play says so', async () => {
    expect((await mediaRefusal({ name: 'clip.mp4' }, true, null)).text).toBe(
      'Could not add clip.mp4: this browser cannot play its video.',
    )
  })

  it('the Linux desktop app adds the install command, with Copy command', async () => {
    const help = { command: 'sudo pacman -S gst-plugins-bad' }
    const out = await mediaRefusal({ name: 'clip.mp4' }, true, help)
    expect(out.text).toBe(
      'Could not add clip.mp4: GladOffice cannot play its video on this computer yet. To add MP4 (H.264 and AAC), run sudo pacman -S gst-plugins-bad in a terminal, then restart GladOffice.',
    )
    expect(codecHelpAction(out.help)?.label).toBe('Copy command')
    expect(codecHelpAction({ command: null })).toBeUndefined()
  })

  it('a file that is not a video keeps Could not import', async () => {
    expect((await mediaRefusal({ name: 'song.mp3' }, false, null)).text).toBe(
      'Could not import song.mp3',
    )
  })
})
