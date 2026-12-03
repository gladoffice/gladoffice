// SPDX-License-Identifier: Apache-2.0
// A video's Info as MP4 tags (docs/format/README.md, In other formats).
import { expect, it } from 'vitest'
import { videoTags } from './tags'

it('a video’s Info becomes its MP4 tags', () => {
  expect(videoTags(undefined)).toBeUndefined()
  expect(videoTags({ subject: 'Not a tag' })).toBeUndefined()
  expect(
    videoTags({
      title: 'Trailer',
      description: 'The first cut',
      authors: [{ name: 'Ann' }, { name: 'Bo', role: 'composer' }, { name: 'Cy', role: 'artist' }],
      license: 'CC-BY-4.0',
      licenseText: 'Ignored while a license is there',
    }),
  ).toEqual({
    title: 'Trailer',
    artist: 'Cy',
    raw: { '©wrt': 'Bo', desc: 'The first cut', cprt: 'CC-BY-4.0' },
  })
  // without artists every author is the artist; the license text stands in for a license
  expect(videoTags({ authors: [{ name: 'Ann' }, { name: 'Bo' }], licenseText: 'Mine' })).toEqual({
    artist: 'Ann; Bo',
    raw: { cprt: 'Mine' },
  })
})
