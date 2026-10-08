<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../../i18n'

  let {
    open,
    onClose,
    title,
    width = 460,
    children,
  }: {
    open: boolean
    onClose: () => void
    title: string
    width?: number
    children: Snippet
  } = $props()

  $effect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
</script>

{#if open}
  <div
    role="presentation"
    class="fixed inset-0 z-[90] flex items-center justify-center bg-scrim/40 p-4"
    onpointerdown={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
  >
    <div
      class="oab-pop max-h-[85vh] overflow-auto rounded-2xl bg-surface p-5 shadow-2xl oab-scroll"
      style:width="{width}px"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold text-ink-900">{title}</h2>
        <button
          type="button"
          onclick={onClose}
          class="flex h-7 w-7 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
          aria-label={t('Close')}
        >
          ✕
        </button>
      </div>
      {@render children()}
    </div>
  </div>
{/if}
