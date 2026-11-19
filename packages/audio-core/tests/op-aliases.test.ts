// SPDX-License-Identifier: Apache-2.0
// The audio apply reads aliases as the CLI does (docs/spec/agent-editors.md, Op aliases and
// unknown fields): the in-app agent and live_tab_execute run through it.
import { expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine } from './helpers'

const RATE = 8000
const voice = () => AudioDoc.fromChannels([sine(440, 1, RATE)], RATE, 'Voice')

it('the in-app audio apply accepts the same aliases', async () => {
  const doc = voice()
  const level = () => peak(doc.renderTrack(doc.tracks[0]!.id, 0, doc.length)[0]!)
  const before = level()
  // the other casing, and gainDb for gain's db
  const r = await applyAudioOps(doc, [{ op: 'Gain', gainDb: -6 }])
  expect('failure' in r).toBe(false)
  expect(level()).toBeCloseTo(before * 10 ** (-6 / 20), 3)
  const bad = await applyAudioOps(voice(), [{ op: 'gain', db: -6, form: 0 }])
  expect(bad).toMatchObject({
    failure: { op: 'gain', reason: 'unknown_field', field: 'form', did_you_mean: 'from' },
  })
})
