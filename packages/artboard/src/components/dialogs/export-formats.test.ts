// SPDX-License-Identifier: Apache-2.0
// The notice after a video export (docs/spec/video.md, 4; docs/spec/desktop.md, Linux media).
import { describe, expect, it } from 'vitest'
import { needsCodecHelp, videoNotice } from './export-formats'

const APT = { command: 'sudo apt install gstreamer1.0-plugins-bad' }

describe('videoNotice', () => {
  it('a browser keeps its wording when MP4 falls back to WebM', () => {
    expect(videoNotice(['fallback'], [], [], 'webm', 'mp4')).toBe(
      'Exported. This browser cannot write MP4, so the video was saved as WebM.',
    )
  })

  it('the Linux desktop app names the command that installs MP4 when MP4 falls back to WebM', () => {
    const text = videoNotice(['fallback', 'poster'], [], [], 'webm', 'mp4', APT)
    expect(text).toContain(
      'GladOffice cannot write MP4 on this computer yet, so the video was saved as WebM.',
    )
    expect(text).toContain(
      'run sudo apt install gstreamer1.0-plugins-bad in a terminal, then restart GladOffice.',
    )
  })

  it('an unknown distribution gets the generic advice', () => {
    expect(videoNotice(['fallback'], [], [], 'webm', 'mp4', { command: null })).toContain(
      'install your distribution’s GStreamer “bad” plugins, then restart GladOffice.',
    )
  })

  it('an MP4 with Opus sound says so, and the Linux desktop app adds the advice', () => {
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    )
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4', APT)).toContain(APT.command)
  })

  it('the clips whose sound could not be read are named', () => {
    expect(videoNotice(['sound-skipped'], [], ['Interview'], 'mp4', 'mp4')).toBe(
      'Exported. Some sounds could not be read and are left out: Interview',
    )
  })

  it('advice follows only notes that missing codecs cause', () => {
    expect(needsCodecHelp(['morph', 'simplified'], 'mp4', 'mp4')).toBe(false)
    // WebM asked for and MP4 written: nothing is missing for MP4
    expect(needsCodecHelp(['fallback'], 'mp4', 'webm')).toBe(false)
    expect(needsCodecHelp(['fallback'], 'webm', 'mp4')).toBe(true)
    for (const n of ['opus-sound', 'no-sound', 'poster', 'sound-skipped'])
      expect(needsCodecHelp([n], 'mp4', 'mp4')).toBe(true)
    expect(videoNotice(['morph'], [], [], 'mp4', 'mp4', APT)).toBe(
      'Exported. Morph plays as a fade.',
    )
  })
})
