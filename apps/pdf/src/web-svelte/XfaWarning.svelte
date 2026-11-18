<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { XfaWarningLabels, XfaWarningState } from '@/app/forms/xfa-warning';

  let {
    state,
    labels,
    onRespond,
  }: {
    state: XfaWarningState;
    labels: XfaWarningLabels;
    onRespond(state: XfaWarningState, accepted: boolean): void;
  } = $props();
  let dialog: HTMLDialogElement;
  const id = $props.id();

  onMount(() => {
    const owner = dialog.ownerDocument;
    const launcher = owner.activeElement as HTMLElement | null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('button:not([data-close])')?.focus({ preventScroll: true });
    return () => {
      const restore = dialog.contains(owner.activeElement) || owner.activeElement === owner.body;
      dialog.close();
      onRespond(state, false);
      if (restore && launcher?.isConnected) launcher.focus({ preventScroll: true });
    };
  });
</script>

<dialog
  bind:this={dialog}
  class="gladoffice-dialog"
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-message`}
  oncancel={(event) => {
    event.preventDefault();
    onRespond(state, false);
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id={`${id}-title`} class="gladoffice-dialog-title">
      {state.kind === 'save' ? labels.saveTitle : labels.title}
    </h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={labels.close}
      onclick={() => onRespond(state, false)}
    ></button>
  </div>
  <p id={`${id}-message`}>{state.kind === 'save' ? labels.saveMessage : labels.openMessage}</p>
  <footer class="gladoffice-dialog-actions">
    <button type="button" onclick={() => onRespond(state, false)}
      >{state.kind === 'save' ? labels.cancel : labels.close}</button
    >
    {#if state.kind === 'save'}
      <button type="button" class="gladoffice-dialog-primary" onclick={() => onRespond(state, true)}
        >{labels.continueSave}</button
      >
    {/if}
  </footer>
</dialog>

<style>
  /* the card, the title bar and the footer are the shared dialog frame (dialog-frame.css) */
  dialog {
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
  }
  p {
    margin: 0;
    line-height: 1.6;
  }
</style>
