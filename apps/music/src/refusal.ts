// SPDX-License-Identifier: Apache-2.0
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { READ_ONLY, RECORDING } from './controller.svelte'
import type { MusicMessage } from './strings'

/** What a refused edit says, in the user's language. */
export function refusal({ error }: OpFailure, readOnly: MusicMessage['key']): MusicMessage {
  if (error === READ_ONLY) return { key: readOnly }
  if (error === RECORDING) return { key: 'recordingLocks' }
  const symbol = /unknown chord symbol "([^"]*)"/.exec(error)?.[1]
  if (symbol !== undefined) return { key: 'unknownChord', params: { symbol } }
  if (/crosses the bar line/.test(error)) return { key: 'crossesBarLine' }
  if (/at least one bar/.test(error)) return { key: 'lastBar' }
  if (/at least one section/.test(error)) return { key: 'lastSection' }
  if (/form would be empty/.test(error)) return { key: 'formEmpty' }
  if (/MIDI 0-127/.test(error)) return { key: 'pitchOutOfRange' }
  if (/dot is allowed/.test(error)) return { key: 'noDotted64th' }
  if (/same pitch/.test(error)) return { key: 'tieNeedsSamePitch' }
  if (/already has pitch/.test(error)) return { key: 'chordHasPitch' }
  if (/tuplet is in the way/.test(error)) return { key: 'tupletInTheWay' }
  if (/does not divide into/.test(error)) return { key: 'tripletTooShort' }
  return { key: 'editRefused' }
}
