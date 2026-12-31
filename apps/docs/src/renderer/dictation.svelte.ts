// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { besideSelection } from '@gladoffice/docs-core/editor/place'
import { closeHistory } from '@tiptap/pm/history'
import { whileFront, type FrontSignal } from '@gladoffice/platform/front'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

const LANGUAGE = 'gladoffice.docs.dictationLanguage'

interface DictationHost {
  lang: string
  /** where the caret is: the body, a header or a text box */
  target: () => Editor
  /** the status bar */
  onAlert: ((message: string) => void) | undefined
  onError: ((error: unknown) => void) | undefined
}

/** Home › Dictate (docs/spec/stt.md, 9). The page has one microphone, so all documents share it. */
class Dictation {
  on = $state(false)
  #run: { ending: AbortController; left: AbortController } | null = null

  /** ends it; the words said until now still come */
  stop() {
    this.#run?.ending.abort()
  }

  /** ends it for a document that is closed or locked: what comes later goes nowhere */
  drop() {
    this.#run?.left.abort()
    this.stop()
  }

  /** the microphone does not listen for a tab nobody sees; returns the unwatch */
  stopBehind = (front: FrontSignal | undefined) => whileFront(front, () => () => this.stop())

  async start(host: DictationHost, opener: HTMLElement) {
    if (this.#run) return
    const run = (this.#run = { ending: new AbortController(), left: new AbortController() })
    const { signal } = run.ending
    try {
      const [{ openTranscribeDialog }, { dictate }, { stringsFor, text: say, uiLang }] =
        await Promise.all([
          import('@gladoffice/tts-ui/transcribe'),
          import('@gladoffice/tts-ui/dictation'),
          import('@gladoffice/tts-ui/strings'),
        ])
      const language = readLocalPref(LANGUAGE) ?? undefined
      const { lang } = host
      const choice = await openTranscribeDialog({
        mode: 'dictate',
        lang,
        target: opener,
        signal,
        ...(language ? { language } : {}),
      })
      if (!choice) return
      const { chosen, ...request } = choice
      writeLocalPref(LANGUAGE, chosen)
      this.on = true
      const strings = await stringsFor(uiLang(lang))
      const status = (share: number | null) =>
        host.onAlert?.(
          share === null
            ? say(strings, uiLang(lang), 'listening')
            : say(strings, uiLang(lang), 'sttDownloading', { percent: Math.floor(100 * share) }),
        )
      try {
        await dictate({
          request,
          signal,
          dropped: run.left.signal,
          onProgress: status,
          onText: (text, spaced) => {
            const editor = host.target()
            if (!run.left.signal.aborted && !editor.isDestroyed && editor.isEditable)
              insertSpoken(editor, text, spaced)
          },
        })
      } catch (error) {
        const { canOpenMicrophone, deniedMicrophone } =
          await import('@gladoffice/platform/microphone')
        const missing = ['NotFoundError', 'NotReadableError'].includes((error as Error).name)
        const key = deniedMicrophone(error)
          ? 'microphoneBlocked'
          : missing || !canOpenMicrophone()
            ? 'noMicrophone'
            : 'sttFailed'
        throw new Error(say(strings, uiLang(lang), key), { cause: error })
      }
    } catch (error) {
      host.onError?.(error)
    } finally {
      if (this.on) host.onAlert?.('')
      this.on = false
      this.#run = null
    }
  }
}

export const dictation = new Dictation()

/** after the selection, never in its place: the words come seconds after they were said */
export function insertSpoken({ state, view }: Editor, text: string, spaced: boolean) {
  const { tr } = state
  besideSelection({ tr })
  const caret = tr.selection.$from
  const before = caret.parent.textBetween(0, caret.parentOffset, undefined, '\ufffc').slice(-1)
  const gap = spaced && before && !/[\s([{“‘«]/.test(before) ? ' ' : ''
  view.dispatch(closeHistory(tr.insertText(gap + text).scrollIntoView()))
}
