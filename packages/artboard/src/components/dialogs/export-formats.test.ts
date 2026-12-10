// SPDX-License-Identifier: Apache-2.0
// The notice after a video export (docs/spec/video.md, 4; docs/spec/desktop.md, Linux media).
import { describe, expect, it, vi } from 'vitest'
import {
  asksMediaHelp,
  exportNotice,
  needsCodecHelp,
  noticeHelp,
  videoNotice,
} from './export-formats'

const APT = { command: 'sudo apt install gstreamer1.0-plugins-bad', aac: true }
const DNF = {
  command: 'sudo dnf install gstreamer1-plugins-bad-free gstreamer1-plugin-openh264',
  aac: false,
}

describe('videoNotice', () => {
  it('a browser keeps its wording when MP4 falls back to WebM', () => {
    expect(videoNotice(['fallback', 'no-h264'], [], [], 'webm', 'mp4')).toBe(
      'Exported. This browser cannot write MP4, so the video was saved as WebM.',
    )
  })

  it('the Linux desktop app names the command that installs MP4 when MP4 falls back to WebM', () => {
    const text = videoNotice(['fallback', 'no-h264'], [], [], 'webm', 'mp4', APT)
    expect(text).toContain(
      'GladOffice cannot write MP4 on this computer yet, so the video was saved as WebM.',
    )
    expect(text).toContain(
      'run sudo apt install gstreamer1.0-plugins-bad in a terminal, then restart GladOffice.',
    )
  })

  it('an unknown distribution gets the generic advice', () => {
    expect(
      videoNotice(['fallback', 'no-h264'], [], [], 'webm', 'mp4', { command: null, aac: true }),
    ).toContain('install your distribution’s GStreamer “bad” plugins, then restart GladOffice.')
  })

  it("an AppImage is pointed to OpenH264, never to the distribution's plugins", () => {
    // it loads only its own plugins (docs/spec/desktop.md, Linux media)
    const appimage = { command: null, aac: true, appimage: true }
    expect(
      videoNotice(['fallback', 'no-h264', 'openh264-offer'], [], [], 'webm', 'mp4', appimage),
    ).toBe(
      'Exported. GladOffice cannot write MP4 on this computer yet, so the video was saved as WebM.\nTurn on “OpenH264 Video Codec provided by Cisco Systems, Inc.” in Settings › Video export to write MP4.',
    )
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4', appimage)).toBe(
      'Exported. The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    )
    // MediaRecorder's WebM (no `no-h264`): the help is still asked and handed over
    const notes = ['fallback', 'openh264-offer']
    expect(asksMediaHelp(notes)).toBe(true)
    expect(noticeHelp(notes, appimage)).toBe(appimage)
    expect(videoNotice(notes, [], [], 'webm', 'mp4', noticeHelp(notes, appimage))).toBe(
      'Exported. GladOffice cannot write MP4 on this computer yet, so the video was saved as WebM.\nTurn on “OpenH264 Video Codec provided by Cisco Systems, Inc.” in Settings › Video export to write MP4.',
    )
    expect(noticeHelp(notes, APT)).toBeNull()
    expect(noticeHelp(['fallback', 'no-h264'], APT)).toBe(APT)
    // elsewhere the switch stays the alternative to the install advice
    expect(
      videoNotice(['fallback', 'no-h264', 'openh264-offer'], [], [], 'webm', 'mp4', APT),
    ).toContain('then restart GladOffice.\nOr turn on “OpenH264')
  })

  it('an MP4 with Opus sound says so, and the Linux desktop app adds the advice', () => {
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    )
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4', APT)).toContain(APT.command)
  })

  it('Fedora gets no AAC advice for Opus sound, but keeps the H.264 advice', () => {
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4', DNF)).toBe(
      'Exported. The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    )
    expect(needsCodecHelp(['opus-sound'], DNF)).toBe(false)
    expect(videoNotice(['fallback', 'no-h264'], [], [], 'webm', 'mp4', DNF)).toContain(DNF.command)
  })

  it('an MP4 refused only at its size or frame rate says so, without install advice', () => {
    const text = videoNotice(['fallback', 'mp4-size'], [], [], 'webm', 'mp4', APT)
    expect(text).toBe(
      'Exported. This browser cannot write MP4 at this size and frame rate, so the video was saved as WebM; a lower resolution or frame rate may give MP4.',
    )
    expect(needsCodecHelp(['fallback', 'mp4-size'])).toBe(false)
  })

  it('the clips whose sound could not be read are named', () => {
    expect(videoNotice(['sound-skipped'], [], ['Interview'], 'mp4', 'mp4')).toBe(
      'Exported. Some sounds could not be read and are left out: Interview',
    )
  })

  it('each note of the export notice is a line of its own', () => {
    // a note that ends in names or in Cisco's credit has no full stop of its own
    expect(
      videoNotice(
        ['sound-skipped', 'poster', 'openh264', 'simplified'],
        ['Spin'],
        ['Clip'],
        'mp4',
        'mp4',
      ),
    ).toBe(
      [
        'Exported. Some sounds could not be read and are left out: Clip',
        'Videos in the pages show their poster frame.',
        'Encoded with OpenH264 Video Codec provided by Cisco Systems, Inc.',
        'Some motion is simplified in video: Spin',
      ].join('\n'),
    )
  })

  it('advice follows only notes that missing codecs cause', () => {
    expect(needsCodecHelp(['morph', 'simplified'])).toBe(false)
    // a WebM asked for and an MP4 written, or MediaRecorder's fallback: no H.264 encoder missing
    expect(needsCodecHelp(['fallback'])).toBe(false)
    expect(needsCodecHelp(['fallback', 'no-h264'])).toBe(true)
    expect(needsCodecHelp(['opus-sound'])).toBe(true)
    // other causes are possible: no advice
    for (const n of ['no-sound', 'poster', 'sound-skipped']) expect(needsCodecHelp([n])).toBe(false)
    expect(videoNotice(['sound-skipped', 'poster'], [], ['Clip'], 'mp4', 'mp4', APT)).not.toContain(
      'restart GladOffice',
    )
    expect(videoNotice(['morph'], [], [], 'mp4', 'mp4', APT)).toBe(
      'Exported. Morph plays as a fade.',
    )
  })
})

describe('exportNotice', () => {
  const out = (notes: string[]) => ({ notes, simplified: [], skipped: [], ext: 'webm' })

  it("Batch convert's video notice carries the install advice the Export dialog shows", async () => {
    let asked = 0
    const ask = async () => (asked++, APT)
    const told = await exportNotice(out(['fallback', 'no-h264']), 'mp4', ask)
    expect(told).toEqual({
      text: videoNotice(['fallback', 'no-h264'], [], [], 'webm', 'mp4', APT),
      help: APT,
    })
    expect(told.text).toContain(APT.command)
    // notes no install helps never ask the desktop app
    expect(await exportNotice(out(['morph']), 'mp4', ask)).toEqual({
      text: 'Exported. Morph plays as a fade.',
      help: null,
    })
    expect(asked).toBe(1)
    // a browser: the browser's wording, no help
    expect(await exportNotice(out(['fallback', 'no-h264']), 'mp4', async () => null)).toEqual({
      text: 'Exported. This browser cannot write MP4, so the video was saved as WebM.',
      help: null,
    })
  })
  it('a help chunk that fails to load leaves the exported video with its notice', async () => {
    vi.doMock('@gladoffice/platform/desktop-media', () => {
      throw new Error('offline')
    })
    expect((await exportNotice(out(['fallback', 'no-h264']), 'mp4')).help).toBeNull()
    vi.doUnmock('@gladoffice/platform/desktop-media')
  })
})
