<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack, type Snippet } from 'svelte'
  import { closeHistory } from '@tiptap/pm/history'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { ListDialogProps } from '../renderer/list-dialog-model'
  import { createFormatDialogSession } from '../renderer/format-dialog-session.svelte'
  import Dialog from './Dialog.svelte'

  let {
    editor,
    canEdit = true,
    returnFocus,
    onClose,
    onApply,
    title,
    class: className,
    okDisabled = false,
    lang,
    command,
    children,
  }: ListDialogProps & {
    onApply: () => void
    title: string
    /** the coverage id of the dialog's OK (data-command, docs/testing/coverage.md) */
    command: string
    class: string
    okDisabled?: boolean
    lang: Lang
    children: Snippet<[boolean, () => boolean, () => void]>
  } = $props()
  const source = untrack(() => editor)
  const session = source
    ? createFormatDialogSession(
        () => editor ?? source,
        () => canEdit,
      )
    : null
  const fallbackFocus = untrack(() => {
    const document = source?.view.dom.ownerDocument
    return document?.activeElement === document?.body ? source?.view.dom : undefined
  })
  let finished = $state(false)
  let disposed = false
  onMount(() => () => {
    disposed = true
  })
  const allowed = $derived(
    !finished &&
      canEdit &&
      editor === source &&
      (!session || (session.writable && session.target === source)),
  )
  function valid() {
    return (
      !disposed &&
      !finished &&
      canEdit &&
      editor === source &&
      (!session || (session.valid() && session.target === source))
    )
  }
  function close() {
    // an OK the host did not close (it refused or threw) still leaves Cancel and Escape
    if (disposed) return
    finished = true
    onClose()
  }
  function submit() {
    if (okDisabled || !valid()) return
    finished = true
    if (source) source.view.dispatch(closeHistory(source.state.tr))
    onApply()
    if (source && !source.isDestroyed) source.view.dispatch(closeHistory(source.state.tr))
  }
</script>

<Dialog
  {lang}
  label={title}
  class={`list-dialog ${className}`}
  onClose={close}
  returnFocus={returnFocus ?? fallbackFocus}
>
  <form
    novalidate
    onsubmit={(event) => {
      event.preventDefault()
      submit()
    }}
  >
    {@render children(allowed, valid, submit)}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{translate(lang, 'ribbonCancel')}</button>
      <button
        type="submit"
        class="gladoffice-dialog-primary"
        data-command={command}
        disabled={!allowed || okDisabled}>{translate(lang, 'ribbonOk')}</button
      >
    </div>
  </form>
</Dialog>
