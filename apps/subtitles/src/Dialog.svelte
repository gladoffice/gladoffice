<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The editor's dialog: the shared frame around a form, Cancel and one action. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'

  let {
    title,
    closeLabel,
    cancel,
    action,
    name,
    children,
    onAction,
    onClose,
  }: {
    title: string
    closeLabel: string
    cancel: string
    action: string
    /** the dialog's `data-su-dialog` */
    name: string
    children: Snippet
    onAction: () => void
    onClose: () => void
  } = $props()

  const uid = $props.id()
</script>

<dialog
  use:modal={onClose}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog gladoffice-form su-dialog"
  aria-labelledby="{uid}-title"
  tabindex="-1"
  data-su-dialog={name}
>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      onAction()
    }}
  >
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{uid}-title">{title}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={closeLabel}
        onclick={onClose}
      ></button>
    </div>
    {@render children()}
    <div class="gladoffice-dialog-actions">
      <button type="button" data-su-cancel onclick={onClose}>{cancel}</button>
      <button type="submit" class="gladoffice-dialog-primary" data-su-action>{action}</button>
    </div>
  </form>
</dialog>

<style>
  .su-dialog {
    width: 400px;
    margin: auto;
  }
</style>
