// SPDX-License-Identifier: Apache-2.0
// The desktop app's phone remote as the slide show sees it (docs/spec/phone-remote.md): the
// server runs in the app's main process (apps/desktop/electron/phone-remote.ts).
import { appIpc } from './desktop-window'
import type { ElectronDesktop } from './desktop'

/** what the phone reads, in finished texts */
export interface PhoneState {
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
  lost: string
  ended: string
  taken: string
}

export interface PhoneServer {
  url: string
  address: string
  /** every address of this computer a phone may reach, the likeliest first */
  addresses: { name: string; address: string }[]
}

/** the phone's commands, its coming and going, and a server the app itself ended */
export type PhoneEvent = 'next' | 'back' | 'black' | 'on' | 'away' | 'stopped'

/** the most characters of notes the app takes */
export const MAX_PHONE_NOTES = 100_000

const app = () => appIpc()?.window.gladofficeDesktop as ElectronDesktop | undefined

/** only the desktop app can listen for a phone */
export const hasPhoneRemote = (): boolean => !!app()

/** Rejects with 'offline', 'no-network' or the system's own text. */
export const startPhoneRemote = (words: PhoneWords, state: PhoneState, address?: string) =>
  app()!.invoke('phone_remote_start', { words, state, address }) as Promise<PhoneServer>

export const showOnPhone = (state: PhoneState) => app()!.invoke('phone_remote_show', { state })

export const stopPhoneRemote = () => app()!.invoke('phone_remote_stop')

/** Returns what stops the listening. */
export const onPhone = (heard: (event: PhoneEvent) => void): (() => void) =>
  app()!.on('phone-remote', (event) => heard(event as PhoneEvent))
