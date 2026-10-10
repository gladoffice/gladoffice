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
    dialog.querySelector('button')?.focus({ preventScroll: true });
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
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-message`}
  oncancel={(event) => {
    event.preventDefault();
    onRespond(state, false);
  }}
>
  <h2 id={`${id}-title`}>{state.kind === 'save' ? labels.saveTitle : labels.title}</h2>
  <p id={`${id}-message`}>{state.kind === 'save' ? labels.saveMessage : labels.openMessage}</p>
  <footer>
    <button type="button" onclick={() => onRespond(state, false)}
      >{state.kind === 'save' ? labels.cancel : labels.close}</button
    >
    {#if state.kind === 'save'}
      <button type="button" class="confirm" onclick={() => onRespond(state, true)}
        >{labels.continueSave}</button
      >
    {/if}
  </footer>
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    padding: var(--space-6);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    color: var(--text);
    background: var(--surface);
    box-shadow: var(--shadow-modal-strong);
    font: var(--text-md) var(--font-ui);
  }
  dialog::backdrop {
    background: var(--color-bg-overlay);
  }
  h2 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-lg);
  }
  p {
    margin: 0;
    line-height: 1.6;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-6);
  }
  button {
    min-height: var(--control-height);
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    color: var(--text);
    background: var(--surface);
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    background: var(--hover);
  }
  button:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
  .confirm {
    background: var(--color-btn-primary);
    color: var(--color-btn-primary-text);
  }
  .confirm:hover {
    background: var(--color-btn-primary-hover);
  }
</style>
