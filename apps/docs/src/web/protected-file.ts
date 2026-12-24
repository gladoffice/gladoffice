// SPDX-License-Identifier: Apache-2.0
// A password-protected workbook or deck (docs/spec/docs-encrypted-files.md, Sheets and
// Slides): the Docs password prompt over the empty editor, then the editor on the package
// inside, whose saves and exports are encrypted again.
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { isPackageName } from '@gladoffice/platform/compound-file'
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import { loadDocsStrings, translate } from '@gladoffice/docs-core/i18n/locale'
import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
import { openErrorText } from '@gladoffice/ui/open-errors'
import { onShellLanguageChanged } from '@gladoffice/ui/shell-language'
import '../renderer/password-form.css'
import { decryptAsked } from './open-password'

export async function mountProtected(
  container: HTMLElement,
  context: EditorContext,
  mountEditor: (container: HTMLElement, context: EditorContext) => Promise<EditorHandle>,
  /** the package inside as a document's: a template opens as a new document */
  asDocument: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<EditorHandle> {
  const source = context.file!
  let lang = uiLang(context.lang)
  await loadDocsStrings(lang)
  dialogFrameStyles(container)
  let asked = false
  const prompt = decryptAsked(
    container,
    source,
    () => lang,
    async (cause, unsupported) =>
      new Error(
        await openErrorText(lang, unsupported ? 'encryptionUnsupported' : 'encryptedDamaged'),
        { cause },
      ),
    // in front of the shell's loading screen
    (shown) => {
      asked = true
      context.onOpeningProgress?.(shown)
    },
  )
  const stop = onShellLanguageChanged((next) => {
    lang = next
    void loadDocsStrings(next).then(prompt.relabel)
  })
  const opened = await prompt.result.catch((error: unknown) => {
    stop()
    throw error
  })
  if (!opened) {
    stop()
    throw new Error(translate(lang, 'appDocsPasswordCancelled'))
  }
  if (opened.signed) context.onSigned?.()
  // a damaged package goes on as it is: its editor says so
  const inside = await asDocument(opened.plain).catch(() => opened.plain)
  /** what leaves the editor: a package keeps the password, any other format says it has none */
  const sealed = async <T extends OfficeFile & { notices?: string[] }>(file: T): Promise<T> => {
    if (isPackageName(file.name)) return { ...file, bytes: await opened.encrypt(file.bytes) }
    // Excel's own password: nobody set one
    if (!asked) return file
    const format = file.name.split('.').pop()!
    const notice = await openErrorText(lang, 'savedWithoutPassword', { format })
    return { ...file, notices: [...(file.notices ?? []), notice] }
  }
  const handle = await mountEditor(container, {
    ...context,
    lang,
    file: { ...source, bytes: inside },
    exportFile: async (file) => context.exportFile(await sealed(file)),
  })
  const { save, exportAs, dispose } = handle
  const own = source.name.split('.').pop()!.toLowerCase()
  return Object.assign(handle, {
    async save(options) {
      const saved = await save.call(handle, options)
      const kept = inside === opened.plain && saved.rev === 0 && saved.id === source.id
      if (kept && (options?.format ?? own) === own) return { ...saved, bytes: source.bytes.slice() }
      return sealed(saved)
    },
    ...(exportAs && {
      exportAs: async (format, options) => sealed(await exportAs.call(handle, format, options)),
    }),
    dispose() {
      stop()
      dispose.call(handle)
    },
  } satisfies Partial<EditorHandle>)
}
