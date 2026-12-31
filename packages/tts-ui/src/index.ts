// SPDX-License-Identifier: Apache-2.0
/**
 * The speech dialog (docs/spec/tts.md, 6 and 11. Public API), shared by the Video editor
 * (narration) and the Audio editor (Insert speech). An editor imports this module when the
 * user opens the dialog; the dialog and the speech client load with it.
 */
import type { SpeechResult, TtsLang } from '@gladoffice/tts'
import { showDialog, type ShowOptions } from './show'
import Dialog from './SpeechDialog.svelte'

export interface SpeechDialogOptions extends ShowOptions {
  /** `narration`: the Video editor's Voice lane (title "Generate narration"); `insert`: the Audio editor */
  mode: 'narration' | 'insert'
  /** prefilled text */
  text?: string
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
export const openSpeechDialog = ({
  mode,
  text,
  ...options
}: SpeechDialogOptions): Promise<SpeechDialogResult | null> =>
  showDialog(Dialog, { mode, ...(text !== undefined ? { text } : {}) }, options)
