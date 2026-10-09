<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Sheets modal card: a dimmed backdrop (a click on it cancels) around a
     role="dialog" card with the modal keyboard contract. -->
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
    /** extra key handling on the card (after Escape and Tab) */
    onkeydown?: (event: KeyboardEvent) => void
    children: Snippet
  } = $props()
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="dialog-backdrop" onclick={() => backdropCloses && onClose()}>
  <div
    class="format-cells-dialog {className}"
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-label={label}
    use:modal={onClose}
    onclick={(event) => event.stopPropagation()}
    {onkeydown}
  >
    {@render children()}
  </div>
</div>
