// SPDX-License-Identifier: Apache-2.0
/**
 * The speech to text dialog (docs/spec/stt.md, 4), shared by Video (Transcribe speech), Audio
 * (Transcribe speech) and Docs (Dictate): the language and the model with the size of its
 * download, asked before anything is downloaded. An editor imports this module on use.
 */
import type { SttModel } from '@gladoffice/stt'
import { showDialog, type ShowOptions } from './show'
import Dialog from './TranscribeDialog.svelte'

export interface TranscribeDialogOptions extends ShowOptions {
  mode: 'transcribe' | 'dictate'
  /** what can be transcribed, the first one chosen; shown when there is a choice */
  sources?: { value: string; label: string }[]
  /** the language chosen last time (`chosen`), or as detected */
  language?: string
}

export interface TranscribeChoice {
  model: SttModel
  /** absent: detected */
  language?: string
  traditional: boolean
  /** the source chosen */
  from?: string
  /** the language as the dialog lists it, to choose it again */
  chosen: string
}

export const openTranscribeDialog = ({
  mode,
  sources = [],
  language = 'auto',
  ...options
}: TranscribeDialogOptions): Promise<TranscribeChoice | null> =>
  showDialog(Dialog, { mode, sources, initial: language }, options)
