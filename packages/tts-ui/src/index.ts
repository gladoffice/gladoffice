// SPDX-License-Identifier: Apache-2.0
/**
 * The speech dialog (docs/spec/tts.md, 6 and 11. Public API), shared by the Video editor
 * (narration) and the Audio editor (Insert speech). An editor imports this module when the
 * user opens the dialog; the dialog and the speech client load with it.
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

/**
 * The editor's kind colour (`--accent` and its pair), set on the editor's root (shell.md, UI
 * consistency), which the dialog on the document's body does not inherit inside the artboard
 * island: read from the root around `target` and handed to the dialog.
 */
function kindColours(target: HTMLElement | undefined): string {
  const root = target?.closest<HTMLElement>('[data-kind]')
  if (!root) return ''
  const style = getComputedStyle(root)
  return ['--accent', '--accent-dark', '--on-accent']
    .map((name) => [name, style.getPropertyValue(name).trim()] as const)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
}

/** opens the dialog; resolves with the result on Generate/Insert, `null` on Cancel */
export async function openSpeechDialog(
  options: SpeechDialogOptions,
): Promise<SpeechDialogResult | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Dialog }] = await Promise.all([
    import('svelte'),
    import('./SpeechDialog.svelte'),
  ])
  if (options.signal?.aborted) return null
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: SpeechDialogResult | null) => {
      options.signal?.removeEventListener('abort', abort)
      if (app) void unmount(app)
      app = null
      resolve(result)
    }
    const abort = () => finish(null)
    options.signal?.addEventListener('abort', abort)
    app = mount(Dialog, {
      target: document.body,
      props: {
        colours: kindColours(options.target),
        mode: options.mode,
        lang: options.lang,
        ...(options.text !== undefined ? { text: options.text } : {}),
        returnFocus: options.target,
        onDone: finish,
      },
    })
  })
}
