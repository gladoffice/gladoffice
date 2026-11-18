<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A card dialog's title bar on the shared dialog frame (packages/ui/src/dialog-frame.css,
     docs/spec/shell.md, UI consistency): the title at the start and the 28 px close button at
     the end. The close button takes the dialog's own Cancel path. -->
<script lang="ts">
  let {
    title,
    close,
    onclose,
    id,
  }: {
    title: string
    /** the translated "Close", the button's name */
    close: string
    onclose: () => void
    id?: string
  } = $props()
</script>

<div class="gladoffice-dialog-header">
  <h2 class="gladoffice-dialog-title" {id}>{title}</h2>
  <button data-close type="button" class="gladoffice-dialog-close" aria-label={close} onclick={onclose} data-pe-dialog-close
  ></button>
</div>
