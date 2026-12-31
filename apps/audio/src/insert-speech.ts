// SPDX-License-Identifier: Apache-2.0
import { openSpeechDialog } from '@gladoffice/tts-ui'
import type { AudioController } from './controller.svelte'

/**
 * Edit › Insert speech… (docs/spec/tts.md, 8): the speech dialog, then the speech in at the
 * cursor (the playhead while playing), one undo step. Loaded on use.
 */
export async function insertSpeech(c: AudioController, target?: HTMLElement): Promise<void> {
  const at = c.playing ? c.player.position() : c.selection.start
  const made = await openSpeechDialog({
    mode: 'insert',
    lang: c.lang,
    ...(target ? { target } : {}),
  })
  if (!made) return
  const { text, voice, speed, speechLang: lang } = made
  const name = c.doc.tracks.length ? {} : { name: c.t('speechTrack') }
  const op = { op: 'tts', text, voice, speed, lang, at: at / c.rate, ...name }
  await c.apply([op], { speak: async () => made.speech })
}
