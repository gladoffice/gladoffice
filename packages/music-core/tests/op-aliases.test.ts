// SPDX-License-Identifier: Apache-2.0
// The music apply reads aliases as the CLI does (docs/spec/agent-editors.md, Op aliases and
// unknown fields): the in-app agent and live_tab_execute run through it.
import { expect, it } from 'vitest'
import { applyMusicOps } from '../src'
import { sample } from './helpers'

it('the in-app music apply accepts the same aliases', () => {
  const r = applyMusicOps(sample(), [{ op: 'addTrack', role: 'bass', name: 'Bass two' }])
  expect('failure' in r).toBe(false)
  const bad = applyMusicOps(sample(), [{ op: 'addTrack', role: 'bass', nmae: 'x' }])
  expect(bad).toMatchObject({
    failure: { op: 'add_track', reason: 'unknown_field', field: 'nmae', did_you_mean: 'name' },
  })
})
