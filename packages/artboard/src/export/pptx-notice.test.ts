// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { TalkRecording } from '../types-show'
import { documentLosses } from './pptx-notice'

const recording: TalkRecording = {
  duration: 1000,
  slides: [{ page: 'a', at: 0 }],
  camera: { clips: [] },
}

it('names what of a recording a file has not got: all of it where no narration was written', () => {
  expect(documentLosses({ recording }, ['Loop'])).toEqual(['Loop', 'Recording', 'Camera picture'])
  expect(documentLosses({ recording }, [], ['Ink'])).toEqual(['Ink'])
  expect(documentLosses({ recording }, [], [])).toEqual([])
  expect(documentLosses({})).toEqual([])
})
