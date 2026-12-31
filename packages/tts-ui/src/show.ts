// SPDX-License-Identifier: Apache-2.0
import { mount, unmount, type Component } from 'svelte'

export interface ShowOptions {
  /** the UI language, for the dialog's strings */
  lang: string
  /** the element the dialog returns focus to */
  target?: HTMLElement
  signal?: AbortSignal
}

export interface ShownProps<Result> {
  lang: string
  /** the editor's kind colour as custom properties */
  colours: string
  returnFocus: HTMLElement | undefined
  onDone: (result: Result | null) => void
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

/** shows a dialog on the page's body; resolves with what it chose, null on Cancel or abort */
export function showDialog<Props extends ShownProps<Result>, Result>(
  dialog: Component<Props>,
  props: Omit<Props, keyof ShownProps<Result>>,
  { lang, target, signal }: ShowOptions,
): Promise<Result | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((resolve) => {
    const finish = (result: Result | null) => {
      signal?.removeEventListener('abort', abort)
      void unmount(app)
      resolve(result)
    }
    const abort = () => finish(null)
    signal?.addEventListener('abort', abort)
    const shown = { lang, colours: kindColours(target), returnFocus: target, onDone: finish }
    const app = mount(dialog, { target: document.body, props: { ...props, ...shown } as Props })
  })
}
