<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { X } from 'lucide';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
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
  class={['modal', width === 'sm' && 'sm', width === 'md' && 'md', width === 'lg' && 'lg']}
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
  <div class="header">
    <div class="titles">
      <h2 id={`${id}-title`} class="title">{title}</h2>
      <p id={`${id}-description`} class={description ? 'description' : 'sr-only'}>
        {description || title}
      </p>
    </div>
    <button type="button" aria-label={t('common.close')} onclick={onClose} class="close">
      <Icon icon={X} size={16} />
    </button>
  </div>
  {@render children()}
</dialog>

<style>
  .modal {
    position: fixed;
    inset: 0;
    z-index: 50;
    margin: auto;
    max-height: calc(100dvh - 2rem);
    max-width: calc(100vw - 2rem);
    overflow-y: auto;
    border-radius: var(--radius-lg);
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
    padding: 1.25rem;
    color: inherit;
    box-shadow: 0 25px 50px -12px var(--pdf-black-25);
    outline-style: none;
  }

  .modal::backdrop {
    background-color: var(--color-bg-overlay);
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

  .header {
    margin-bottom: 0.75rem;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .titles {
    min-width: 0;
    overflow-wrap: break-word;
  }

  .title {
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary);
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

  .close {
    flex-shrink: 0;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .close:hover {
      background-color: var(--bg-hover-subtle);
    }
  }
</style>
