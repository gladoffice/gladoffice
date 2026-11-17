<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Sheets modal card: a native modal <dialog> (the shared `modal` action,
     @gladoffice/ui/modal); a click on its
     dimmed backdrop cancels unless the dialog says otherwise. Its native controls take the
     shared form look (`gladoffice-form`, docs/spec/shell.md, UI consistency). -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'

  let {
    label,
    className = '',
    onClose,
    backdropCloses = true,
    onkeydown,
    children,
  }: {
    label: string
    /** classes after .format-cells-dialog (each dialog's own layout class) */
    className?: string
    onClose: () => void
    backdropCloses?: boolean
    /** extra key handling on the card */
    onkeydown?: (event: KeyboardEvent) => void
    children: Snippet
  } = $props()

  /** a click on the backdrop: the dialog itself, outside its box */
  function onClick(event: MouseEvent): void {
    if (backdropCloses && onBackdrop(event.currentTarget as HTMLDialogElement, event)) onClose()
  }
</script>

<!-- svelte-ignore a11y_no_redundant_roles, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  class="format-cells-dialog gladoffice-form {className}"
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={label}
  use:modal={onClose}
  onclick={onClick}
  {onkeydown}
>
  {@render children()}
</dialog>
