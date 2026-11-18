<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '@/web-svelte/reactive';

  let {
    title,
    description,
    width = 'sm',
    testId,
    onClose,
    children,
  }: {
    title: string;
    description?: string;
    width?: 'sm' | 'md' | 'lg';
    testId?: string;
    onClose: () => void;
    children: Snippet;
  } = $props();
  const id = $props.id();
  const launcher = document.activeElement as HTMLElement | null;
  let dialog: HTMLDialogElement;
  $effect(() => {
    dialog.showModal();
    if (!dialog.contains(document.activeElement)) dialog.querySelector('button')?.focus();
    return () => {
      dialog.close();
      if (launcher?.isConnected) launcher.focus({ preventScroll: true });
    };
  });
</script>

<dialog
  bind:this={dialog}
  data-testid={testId}
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-description`}
  class={[
    'modal',
    'gladoffice-dialog',
    'gladoffice-form',
    width === 'sm' && 'sm',
    width === 'md' && 'md',
    width === 'lg' && 'lg',
  ]}
  oncancel={(event) => {
    event.preventDefault();
    onClose();
  }}
  onclick={(event) => {
    // Padding belongs to the dialog too; only clicks outside its box dismiss it.
    const box = dialog.getBoundingClientRect();
    if (
      event.target === dialog &&
      (event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom)
    )
      onClose();
  }}
>
  <div class="gladoffice-dialog-header">
    <div class="titles">
      <h2 id={`${id}-title`} class="gladoffice-dialog-title">{title}</h2>
      <p id={`${id}-description`} class={description ? 'description' : 'sr-only'}>
        {description || title}
      </p>
    </div>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('common.close')}
      onclick={onClose}
    ></button>
  </div>
  {@render children()}
</dialog>

<style>
  /* the frame is dialog-frame.css; this keeps the window's room, the sizes and the stacking */
  .modal {
    position: fixed;
    inset: 0;
    z-index: 50;
    margin: auto;
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    outline-style: none;
  }

  .sm {
    width: 380px;
  }

  .md {
    width: 520px;
  }

  .lg {
    width: 720px;
  }

  .titles {
    flex: 1;
    min-width: 0;
    overflow-wrap: break-word;
  }

  .description {
    margin-top: 0.25rem;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }
</style>
