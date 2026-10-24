<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { X } from 'lucide';
  import Icon from '@/web-svelte/Icon.svelte';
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
    'fixed inset-0 z-50 m-auto max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 text-inherit shadow-2xl outline-none backdrop:bg-(--color-bg-overlay)',
    width === 'sm' && 'w-[380px]',
    width === 'md' && 'w-[520px]',
    width === 'lg' && 'w-[720px]',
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
  <div class="mb-3 flex items-start justify-between gap-4">
    <div class="min-w-0 break-words">
      <h2 id={`${id}-title`} class="text-[15px] font-semibold text-slate-900">{title}</h2>
      <p
        id={`${id}-description`}
        class={description ? 'mt-1 text-[13px] text-slate-600' : 'sr-only'}
      >
        {description || title}
      </p>
    </div>
    <button
      type="button"
      aria-label={t('common.close')}
      onclick={onClose}
      class="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100"
    >
      <Icon icon={X} size={16} />
    </button>
  </div>
  {@render children()}
</dialog>
