<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Sheets modal card: a native modal <dialog> (the `modal` action); a click on its
     dimmed backdrop cancels unless the dialog says otherwise. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { modal } from '../modal'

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
  function onBackdrop(event: MouseEvent): void {
    const card = event.currentTarget as HTMLDialogElement
    if (!backdropCloses || event.target !== card) return
    const box = card.getBoundingClientRect()
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      onClose()
  }
</script>

<!-- svelte-ignore a11y_no_redundant_roles, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  class="format-cells-dialog {className}"
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={label}
  use:modal={onClose}
  onclick={onBackdrop}
  {onkeydown}
>
  {@render children()}
</dialog>
