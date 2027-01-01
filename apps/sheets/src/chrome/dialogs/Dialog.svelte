<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Sheets modal card: a native modal <dialog> (the shared `modal` action,
     @gladoffice/ui/modal); a click on its
     dimmed backdrop cancels unless the dialog says otherwise. It takes the shared dialog
     frame (`gladoffice-dialog`: the title bar with the close button here, the footer is each
     dialog's `gladoffice-dialog-actions`) and its native controls the shared form look
     (`gladoffice-form`), docs/spec/shell.md, UI consistency. -->
<script lang="ts">
  import { onDestroy, tick, type Snippet } from 'svelte'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import { getChrome } from '../context'

  let {
    label,
    title,
    className = '',
    onClose,
    backdropCloses = true,
    onkeydown,
    children,
  }: {
    label: string
    /** the visible title in the title bar (the dialog's name for assistive technology is `label`) */
    title: string
    /** classes after .format-cells-dialog (each dialog's own layout class) */
    className?: string
    onClose: () => void
    backdropCloses?: boolean
    /** extra key handling on the card */
    onkeydown?: (event: KeyboardEvent) => void
    children: Snippet
  } = $props()

  const chrome = getChrome()

  // `modal` gives the focus back to the opener, which a ribbon that folded meanwhile took away
  onDestroy(async () => {
    await tick()
    if (document.activeElement === document.body) chrome.actions.focusGrid()
  })

  /** a click on the backdrop: the dialog itself, outside its box */
  function onClick(event: MouseEvent): void {
    if (backdropCloses && onBackdrop(event.currentTarget as HTMLDialogElement, event)) onClose()
  }
</script>

<!-- svelte-ignore a11y_no_redundant_roles -->
<dialog
  class="format-cells-dialog gladoffice-dialog gladoffice-form {className}"
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={label}
  use:modal={onClose}
  onclick={onClick}
  {onkeydown}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title">{title}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={chrome.t('dlgClose')}
      onclick={onClose}
    ></button>
  </div>
  {@render children()}
</dialog>
