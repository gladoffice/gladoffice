// SPDX-License-Identifier: Apache-2.0
/** Projects built in code for the .gladaudio tests (docs/format/gladaudio.md). */
import { strFromU8, strToU8 } from 'fflate'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { AudioDoc, type Channels } from '../src/model'
import { keepSourceMedia } from '../src/source-media'
import { readWav, writeWav } from '../src/wav'
import type { ProjectEntries } from '../src/project'
import { sine } from './helpers'

export const RATE = 48000

/** a WAV file and the channels the editor decodes from it, noted as an import */
export function imported(
  seconds: number,
  freq = 440,
  name = 'take.wav',
  rate = RATE,
  count = 1,
): { bytes: Uint8Array; channels: Channels } {
  const bytes = writeWav(
    Array.from({ length: count }, () => sine(freq, seconds, rate, 0.25)),
    rate,
  )
  const channels = readWav(bytes).channels
  keepSourceMedia(channels, {
    bytes,
    rate,
    channels: count,
    frames: channels[0]!.length,
    name,
  })
  return { bytes, channels }
}

/** a two-track stereo project: a voice of two clips, a music track, a label */
export function twoTracks(): AudioDoc {
  const voice = imported(1, 440, 'voice.wav')
  const music = imported(2, 220, 'music.wav')
  return new AudioDoc(
    RATE,
    2,
    [
      {
        id: 't1',
        name: 'Voice',
        clips: [
          { source: voice.channels, offset: 0, length: RATE / 2, at: 0, id: 'c1' },
          {
            source: voice.channels,
            offset: RATE / 2,
            length: RATE / 2,
            at: RATE,
            id: 'c2',
            volume: 0.5,
            fadeOut: { length: 4800, curve: 'equalPower' },
          },
        ],
        volume: 1,
        mute: false,
        solo: false,
        ducking: { amount: 9, attack: 0.05, release: 0.3 },
      },
      {
        id: 't2',
        name: 'Music',
        clips: [
          {
            source: music.channels,
            offset: 0,
            length: 2 * RATE,
            at: 0,
            id: 'c3',
            fadeIn: { length: RATE / 10 },
          },
        ],
        volume: 0.4,
        mute: false,
        solo: false,
        pan: -0.5,
        colour: 'violet',
      },
    ],
    [
      { id: 'l1', at: 0, end: RATE, text: 'Intro' },
      { id: 'l2', at: RATE * 1.5, end: RATE * 1.5, text: 'Breath' },
    ],
  )
}

/** the entries with project.json replaced by `edit`'s change of its JSON */
export function editJson(
  entries: ProjectEntries,
  edit: (json: Record<string, unknown>) => void,
): ProjectEntries {
  const json = JSON.parse(strFromU8(entries.get('project.json')!)) as Record<string, unknown>
  edit(json)
  return new Map([...entries, ['project.json', strToU8(JSON.stringify(json, null, 2))]])
}

/** the entry name a sound's bytes take */
export const mediaName = (bytes: Uint8Array, ext: string) =>
  `media/${sha256Hex(bytes).slice(0, 16)}.${ext}`

export const jsonOf = (entries: ProjectEntries) => strFromU8(entries.get('project.json')!)
