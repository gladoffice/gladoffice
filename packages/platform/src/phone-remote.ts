// SPDX-License-Identifier: Apache-2.0
// The desktop app's phone remote as the slide show sees it (docs/spec/phone-remote.md): the
// server runs in the app's main process (apps/desktop/electron/phone-remote.ts).
import { electron } from './desktop-window'

/** what the phone reads, in finished texts */
export interface PhoneState {
  index: number
  slide: string
  notes: string
  elapsed: string
  clock: string
  black: boolean
}

/** the words of the phone's page */
export interface PhoneWords {
  lang: string
  dir: 'ltr' | 'rtl'
  next: string
  back: string
  black: string
  notes: string
  slides: string
  /** a slide's name, with {n} and {count} */
  slide: string
  point: string
  lost: string
  ended: string
  taken: string
}

/** a slide in the phone's list; `ratio` is its width over its height */
export interface PhoneSlide {
  ratio: number
  hidden: boolean
}

export interface PhoneServer {
  url: string
  address: string
  /** every address of this computer a phone may reach, the likeliest first */
  addresses: { name: string; address: string }[]
}

/**
 * the phone's commands, a slide whose picture it waits for, its coming and going, and a server the
 * app itself ended. `point` is the laser in thousandths of the slide, null when lifted.
 */
export type PhoneEvent =
  | 'next'
  | 'back'
  | 'black'
  | 'on'
  | 'away'
  | 'stopped'
  | { go: number }
  | { picture: number }
  | { point: [number, number] | null }

/** the most characters of notes the app takes */
export const MAX_PHONE_NOTES = 100_000

/** only the desktop app can listen for a phone */
export const hasPhoneRemote = (): boolean => !!electron()

/** Rejects with 'offline', 'no-network' or the system's own text. */
export const startPhoneRemote = (
  words: PhoneWords,
  slides: PhoneSlide[],
  state: PhoneState,
  address?: string,
) =>
  electron()!.invoke('phone_remote_start', {
    words,
    slides,
    state,
    address,
  }) as Promise<PhoneServer>

export const showOnPhone = (state: PhoneState) => electron()!.invoke('phone_remote_show', { state })

/** a slide's picture (JPEG) for the phone that asked; no bytes when it could not be drawn */
export const sendPhonePicture = (slide: number, jpeg: Uint8Array) =>
  electron()!.invoke('phone_remote_picture', { slide }, jpeg)

export const stopPhoneRemote = () => electron()!.invoke('phone_remote_stop')

/** Returns what stops the listening. */
export const onPhone = (heard: (event: PhoneEvent) => void): (() => void) =>
  electron()!.on('phone-remote', (event) => heard(event as PhoneEvent))
