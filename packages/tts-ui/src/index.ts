// SPDX-License-Identifier: Apache-2.0
/**
 * The speech dialog (docs/spec/tts.md, 11. Public API). STUB: worker E2 builds the
 * dialog; the Video editor (narration) and the Audio editor (Insert speech) code against
 * this signature. The module is loaded only when the user opens the dialog.
 */
import type { SpeechResult, TtsLang } from '@gladoffice/tts'

export interface SpeechDialogOptions {
  /** `narration`: the Video editor's Voice lane (title "Generate narration"); `insert`: the Audio editor */
  mode: 'narration' | 'insert'
  /** the UI language, for the dialog's strings and the default voice */
  lang: string
  /** prefilled text */
  text?: string
  /** the element the dialog returns focus to */
  target?: HTMLElement
  signal?: AbortSignal
}

/** what the user generated: the speech and the settings used */
export interface SpeechDialogResult {
  speech: SpeechResult
  text: string
  voice: string
  speed: number
  speechLang: TtsLang
}

/** opens the dialog; resolves with the result on Generate/Insert, `null` on Cancel */
export async function openSpeechDialog(
  options: SpeechDialogOptions,
): Promise<SpeechDialogResult | null> {
  void options
  throw new Error('The speech dialog is not built yet')
}
