// SPDX-License-Identifier: Apache-2.0
// The notice after a video export (docs/spec/video.md, 4).
import { describe, expect, it } from 'vitest'
import { hasMovingField } from '../../export/video/split'
import { createLightField } from '../../lightfield/insert'
import { createPage } from '../../utils/factory'
import { hyperFramesNotice, videoNotice } from './export-formats'

it('a HyperFrames export names the music that no longer ducks apart from the motion', () => {
  const duck = { id: 'm', name: 'Song', what: 'duck' as const }
  const still = { id: 'e', name: 'Title', what: 'lightfield' as const }
  const motion = 'Exported. Some motion stays at its end state: Title'
  const sound = 'The music does not get quieter under the voice: Song'
  expect(hyperFramesNotice([])).toBe('')
  expect(hyperFramesNotice([still, still])).toBe(motion)
  expect(hyperFramesNotice([duck])).toBe(`Exported. ${sound}`)
  expect(hyperFramesNotice([duck, still])).toBe(`${motion}\n${sound}`)
})

describe('videoNotice', () => {
  it('the browser says when MP4 falls back to WebM', () => {
    expect(videoNotice(['fallback'], [], [], 'webm', 'mp4')).toBe(
      'Exported. This browser cannot write MP4, so the video was saved as WebM.',
    )
  })

  it('an MP4 with Opus sound says so', () => {
    expect(videoNotice(['opus-sound'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    )
  })

  it('an MP4 refused only at its size or frame rate says so', () => {
    expect(videoNotice(['fallback', 'mp4-size'], [], [], 'webm', 'mp4')).toBe(
      'Exported. This browser cannot write MP4 at this size and frame rate, so the video was saved as WebM; a lower resolution or frame rate may give MP4.',
    )
  })

  it('the clips whose sound could not be read are named', () => {
    expect(videoNotice(['sound-skipped'], [], ['Interview'], 'mp4', 'mp4')).toBe(
      'Exported. Some sounds could not be read and are left out: Interview',
    )
  })

  it('a browser without canvas filters says what is missing and where to export', () => {
    expect(videoNotice(['no-filters'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. This browser cannot draw some of the blurs, shadows and color changes in a video, so they are missing. Chrome, Edge and Firefox can.',
    )
  })

  it('a light field that stands still in the video is named', () => {
    expect(videoNotice(['lightfield-still'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. Light fields are shown still in the video.',
    )
    const page = { ...createPage(), elements: [createLightField({ width: 1280, height: 720 })] }
    expect(hasMovingField([page])).toBe(true)
    expect(hasMovingField([createPage()])).toBe(false)
  })

  it('each note of the export notice is a line of its own', () => {
    // a note that ends in names has no full stop of its own
    expect(
      videoNotice(['sound-skipped', 'poster', 'simplified'], ['Spin'], ['Clip'], 'mp4', 'mp4'),
    ).toBe(
      [
        'Exported. Some sounds could not be read and are left out: Clip',
        'Videos in the pages show their poster frame.',
        'Some motion is simplified in video: Spin',
      ].join('\n'),
    )
    expect(videoNotice(['morph'], [], [], 'mp4', 'mp4')).toBe('Exported. Morph plays as a fade.')
  })
})
