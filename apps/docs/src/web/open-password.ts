// SPDX-License-Identifier: Apache-2.0
// The password to open an encrypted Word file, asked over the editor area before
// the editor mounts (docs/spec/docs-encrypted-files.md).
import { flushSync, mount, unmount } from 'svelte'
import type { OfficeFile } from '@gladoffice/platform'
import {
  decryptDocx,
  DocxCryptoError,
  unaskedPassword,
  type DecryptedDocx,
} from '@gladoffice/docs-core/docx-crypto'
import type { Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { hasSignature } from '@gladoffice/ooxml-repair/has-signature'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import PasswordDialog from '../web-svelte/PasswordDialog.svelte'
import type { PasswordDialogProps } from '../web-svelte/protection-props'

const WRONG_PASSWORD = Symbol('wrong password')

/** Cancel: told, never offered for a bug report (`isInputError`). */
export const passwordCancelled = (lang: Lang): Error =>
  Object.assign(new Error(translate(lang, 'appDocsPasswordCancelled')), { input: true })

interface OpenPasswordPrompt<T> {
  /** The attempt's result, or null when the user cancels. */
  result: Promise<T | null>
  /** Relabel after a live language switch. */
  relabel(): void
  close(): void
}

/**
 * Ask until `attempt` succeeds or the user cancels. `attempt` answers the
 * `wrongPassword` token it is given to ask again; any error it throws ends the
 * prompt with it.
 */
function askOpenPassword<T>(
  container: HTMLElement,
  name: string,
  lang: () => Lang,
  attempt: (
    password: string,
    wrongPassword: typeof WRONG_PASSWORD,
  ) => Promise<T | typeof WRONG_PASSWORD>,
): OpenPasswordPrompt<T> {
  let settle!: { resolve(value: T | null): void; reject(error: unknown): void }
  const result = new Promise<T | null>((resolve, reject) => (settle = { resolve, reject }))
  let wrong = false
  const labels = () => ({
    title: translate(lang(), 'appOpenPwdTitle'),
    body: translate(lang(), 'appOpenPwdBody', { name }),
    label: translate(lang(), 'appDocPwdLabel'),
    placeholder: translate(lang(), 'appOpenPwdPlaceholder'),
    error: wrong ? translate(lang(), 'appDocPwdWrong') : '',
    submitLabel: translate(lang(), 'appOk'),
    cancelLabel: translate(lang(), 'appCancel'),
    lang: lang(),
  })
  const props = createComponentProps<PasswordDialogProps & { lang: Lang }>({
    ...labels(),
    value: '',
    busy: false,
    onChange(value) {
      props.value = value
      wrong = false
      props.error = ''
    },
    async onSubmit() {
      props.busy = true
      try {
        const opened = await attempt(props.value, WRONG_PASSWORD)
        if (opened === WRONG_PASSWORD) {
          wrong = true
          props.error = translate(lang(), 'appDocPwdWrong')
          return
        }
        close()
        settle.resolve(opened)
      } catch (error) {
        close()
        settle.reject(error)
      } finally {
        props.busy = false
      }
    },
    onCancel() {
      close()
      settle.resolve(null)
    },
  })
  const root = flushSync(() => mount(PasswordDialog, { target: container, props }))
  let closed = false
  function close() {
    if (closed) return
    closed = true
    props.value = ''
    void unmount(root)
  }
  return {
    result,
    relabel() {
      if (!closed) flushSync(() => Object.assign(props, labels()))
    },
    close() {
      close()
      settle.resolve(null)
    },
  }
}

/** The opened file, and whether the package inside is signed, which only its editor can see */
type Opened = DecryptedDocx & { signed: boolean }

/**
 * Ask for `file`'s password and decrypt it; `failure` says why it cannot be decrypted at all.
 * `showing` hears when the prompt is there: not for a workbook under Excel's own password, nor
 * for a file that no password opens.
 */
export const decryptAsked = (
  container: HTMLElement,
  file: OfficeFile,
  lang: () => Lang,
  failure: (error: unknown, unsupported: boolean) => Error | Promise<Error>,
  showing?: (shown: boolean) => void,
): OpenPasswordPrompt<Opened> => {
  const attempt = async (password: string | undefined, wrongPassword: typeof WRONG_PASSWORD) => {
    try {
      const opened = await decryptDocx(file.bytes, password)
      return { ...opened, signed: hasSignature(opened.plain) }
    } catch (error) {
      const reason = error instanceof DocxCryptoError ? error.reason : undefined
      if (reason === 'wrong-password') return wrongPassword
      throw await failure(error, reason === 'unsupported')
    }
  }
  let prompt: OpenPasswordPrompt<Opened> | undefined
  let closed = false
  return {
    result: attempt(unaskedPassword(file.name), WRONG_PASSWORD).then((opened) => {
      if (opened !== WRONG_PASSWORD) return opened
      if (closed) return null
      prompt = askOpenPassword(container, file.name, lang, attempt)
      showing?.(true)
      return prompt.result.finally(() => showing?.(false))
    }),
    relabel: () => prompt?.relabel(),
    close() {
      closed = true
      prompt?.close()
    },
  }
}
