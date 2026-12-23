// SPDX-License-Identifier: Apache-2.0
// A password-protected workbook or deck (docs/spec/docs-encrypted-files.md, Sheets and
// Slides): the Docs password prompt over the empty editor, then the editor on the package
// inside, whose saves are encrypted again.
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import { loadDocsStrings, translate } from '@gladoffice/docs-core/i18n/locale'
import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
import { openErrorText } from '@gladoffice/ui/open-errors'
import { onShellLanguageChanged } from '@gladoffice/ui/shell-language'
import '../renderer/password-form.css'
import { decryptAsked } from './open-password'

/** The Excel and PowerPoint packages, which can hold a password */
const PACKAGE = /\.(xls[xm]|xlt[xm]|pp[ts][xm]|pot[xm])$/i

export async function mountProtected(
  container: HTMLElement,
  context: EditorContext,
  mountEditor: (container: HTMLElement, context: EditorContext) => Promise<EditorHandle>,
): Promise<EditorHandle> {
  const source = context.file!
  let lang = uiLang(context.lang)
  await loadDocsStrings(lang)
  dialogFrameStyles(container)
  const prompt = decryptAsked(
    container,
    source,
    () => lang,
    async (cause, unsupported) =>
      new Error(
        await openErrorText(lang, unsupported ? 'encryptionUnsupported' : 'encryptedDamaged'),
        { cause },
      ),
  )
  const stop = onShellLanguageChanged((next) => {
    lang = next
    void loadDocsStrings(next).then(prompt.relabel)
  })
  // in front of the shell's loading screen
  context.onOpeningProgress?.(true)
  const opened = await prompt.result.finally(() => context.onOpeningProgress?.(false))
  if (!opened) {
    stop()
    throw new Error(translate(lang, 'appDocsPasswordCancelled'))
  }
  const handle = await mountEditor(container, {
    ...context,
    lang,
    file: { ...source, bytes: opened.plain },
  })
  const { save, dispose } = handle
  return Object.assign(handle, {
    async save(options) {
      const saved = await save.call(handle, options)
      if (!options?.format && saved.rev === 0 && saved.id === source.id)
        return { ...saved, bytes: source.bytes.slice() }
      if (PACKAGE.test(saved.name)) return { ...saved, bytes: await opened.encrypt(saved.bytes) }
      const format = saved.name.split('.').pop()!
      const notice = await openErrorText(lang, 'savedWithoutPassword', { format })
      return { ...saved, notices: [...(saved.notices ?? []), notice] }
    },
    dispose() {
      stop()
      dispose.call(handle)
    },
  } satisfies Partial<EditorHandle>)
}
