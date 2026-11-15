<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { modal } from '@gladoffice/ui/modal';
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
  const id = $props.id();

  // a native modal dialog (@gladoffice/ui/modal); closing it any way declines
  onMount(() => () => onRespond(state, false));
</script>

<dialog
  use:modal={() => onRespond(state, false)}
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-message`}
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
