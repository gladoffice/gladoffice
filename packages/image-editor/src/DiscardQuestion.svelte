<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Escape with unapplied edits in the Edit image modal (docs/spec/image-editor.md):
     "Discard your changes?" in the editor's centred dialog. Keep editing is focused, and
     Enter and Escape choose it. -->
<script lang="ts">
  import DialogHeader from './DialogHeader.svelte'
  import type { DialogProps } from './tools/context'

  let {
    ctx,
    close,
    done,
  }: DialogProps & {
    /** true: discard the edits; false: keep editing */
    done: (discard: boolean) => void
  } = $props()

  const headingId = $props.id()
  let keep = $state<HTMLButtonElement>()
  $effect(() => keep?.focus({ preventScroll: true }))

  export function ok() {
    done(false)
  }
  export function cancel() {
    done(false)
  }
</script>

<div class="pe-discard" role="alertdialog" aria-labelledby={headingId} data-pe-discard-question>
  <DialogHeader id={headingId} title={ctx.t('discardTitle')} close={ctx.t('close')} onclose={() => (done(false), close())} />
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (done(true), close())} data-pe-discard>{ctx.t('discardChanges')}</button>
    <button type="button" class="gladoffice-dialog-primary" bind:this={keep} onclick={() => (done(false), close())} data-pe-keep-editing>{ctx.t('keepEditing')}</button>
  </div>
</div>
