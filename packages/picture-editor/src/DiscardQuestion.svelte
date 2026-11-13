<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Escape with unapplied edits in the Edit image modal (docs/spec/picture-editor.md):
     "Discard your changes?" in the editor's centred dialog. Keep editing is focused, and
     Enter and Escape choose it. -->
<script lang="ts">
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
  <h3 id={headingId}>{ctx.t('discardTitle')}</h3>
  <div class="pe-discard-buttons">
    <button type="button" class="pe-text-button" onclick={() => (done(true), close())} data-pe-discard>{ctx.t('discardChanges')}</button>
    <button type="button" class="pe-text-button pe-primary" bind:this={keep} onclick={() => (done(false), close())} data-pe-keep-editing>{ctx.t('keepEditing')}</button>
  </div>
</div>

<style>
  .pe-discard {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-discard-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 4px;
  }
  h3 {
    margin: 0;
    font-size: 13px;
  }
</style>
