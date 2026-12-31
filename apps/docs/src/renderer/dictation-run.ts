// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { besideSelection } from '@gladoffice/docs-core/editor/place'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

const LANGUAGE = 'gladoffice.docs.dictationLanguage'

export interface DictationHost {
  lang: string
  /** where the caret is: the body, a header or a text box */
  target: () => Editor
  /** the status bar */
  onAlert: ((message: string) => void) | undefined
  onError: ((error: unknown) => void) | undefined
}

/** asks, then writes what is said until `ending`; after `left` nothing goes in */
export async function runDictation(
  host: DictationHost,
  opener: HTMLElement,
  ending: AbortSignal,
  left: AbortSignal,
  onStart: () => void,
) {
  const [{ openTranscribeDialog }, { dictate }, { stringsFor, text: say, uiLang }] =
    await Promise.all([
      import('@gladoffice/tts-ui/transcribe'),
      import('@gladoffice/tts-ui/dictation'),
      import('@gladoffice/tts-ui/strings'),
    ])
  const language = readLocalPref(LANGUAGE) ?? undefined
  const choice = await openTranscribeDialog({
    mode: 'dictate',
    lang: host.lang,
    target: opener,
    signal: ending,
    ...(language ? { language } : {}),
  })
  if (!choice) return
  const { chosen, ...request } = choice
  writeLocalPref(LANGUAGE, chosen)
  onStart()
  const lang = uiLang(host.lang)
  const strings = await stringsFor(lang)
  try {
    await dictate({
      request,
      signal: ending,
      dropped: left,
      onProgress: (share, smaller) =>
        host.onAlert?.(
          share === null
            ? (smaller ? `${say(strings, lang, 'smallerModel')} ` : '') +
                say(strings, lang, 'listening')
            : say(strings, lang, 'sttDownloading', { percent: Math.floor(100 * share) }),
        ),
      onText: (text, spaced) => {
        const editor = host.target()
        if (!left.aborted && !editor.isDestroyed && editor.isEditable)
          insertSpoken(editor, text, spaced)
      },
    })
  } catch (error) {
    const { canOpenMicrophone, deniedMicrophone } = await import('@gladoffice/platform/microphone')
    const missing = ['NotFoundError', 'NotReadableError'].includes((error as Error).name)
    const key = deniedMicrophone(error)
      ? 'microphoneBlocked'
      : missing || !canOpenMicrophone()
        ? 'noMicrophone'
        : 'sttFailed'
    throw new Error(say(strings, lang, key), { cause: error })
  }
}

/** after the selection, never in its place: the words come seconds after they were said */
export function insertSpoken({ state, view }: Editor, text: string, spaced: boolean) {
  const { tr } = state
  besideSelection({ tr })
  const caret = tr.selection.$from
  const before = caret.parent.textBetween(0, caret.parentOffset, undefined, '\ufffc').slice(-1)
  const gap = spaced && before && !/[\s([{“‘«]/.test(before) ? ' ' : ''
  view.dispatch(closeHistory(tr.insertText(gap + text).scrollIntoView()))
}
