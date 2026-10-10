<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render field-code editing in Svelte with captured editor and undo boundaries. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { closeHistory } from '@tiptap/pm/history'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { FieldDialogProps } from '../renderer/field-prompt-props'
  import { createFormatDialogSession } from '../renderer/format-dialog-session.svelte'
  import PromptModal from './PromptModal.svelte'

  let {
    instr,
    onSubmit,
    onClose,
    editor,
    canEdit = true,
    documentKey,
    returnFocus,
    lang,
  }: FieldDialogProps & { lang: Lang } = $props()
  const source = untrack(() => editor)
  const sourceInstruction = untrack(() => instr)
  const editorFocus = untrack(() => source?.view.dom)
  const session = source
    ? createFormatDialogSession(
        () => editor ?? source,
        () => canEdit,
      )
    : null
  const allowed = $derived(
    canEdit &&
      editor === source &&
      instr === sourceInstruction &&
      (!session || (session.writable && session.target === source)),
  )
  function submit(code: string) {
    if (!allowed || (session && (!session.valid() || session.target !== source))) return
    if (source) source.view.dispatch(closeHistory(source.state.tr))
    onSubmit(code)
    if (source && !source.isDestroyed) source.view.dispatch(closeHistory(source.state.tr))
  }
</script>

<PromptModal
  title={translate(lang, 'appFieldDialogTitle')}
  inputLabel={translate(lang, 'appFieldCode')}
  initial={sourceInstruction}
  spellcheck={false}
  selectOnOpen={false}
  okKey="ribbonOk"
  cancelKey="ribbonCancel"
  canSubmit={allowed}
  {documentKey}
  returnFocus={returnFocus ?? editorFocus}
  {lang}
  {onClose}
  onSubmit={submit}
/>
