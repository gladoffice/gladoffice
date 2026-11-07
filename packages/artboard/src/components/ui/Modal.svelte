<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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

  const headingId = $props.id()
  let panel = $state<HTMLDivElement>()

  $effect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // A named modal dialog: it takes focus on open (its first control, not the
  // close button) and hands it back to whatever had it on close.
  $effect(() => {
    if (!open || !panel) return
    const opener = document.activeElement as HTMLElement | null
    const first = panel.querySelector<HTMLElement>(
      'input, select, textarea, button:not([data-close]), [tabindex]:not([tabindex="-1"])',
    )
    ;(first ?? panel).focus({ preventScroll: true })
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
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
      bind:this={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      tabindex="-1"
      class="artboard-pop max-h-[85vh] max-w-full overflow-auto rounded-2xl bg-surface p-5 shadow-2xl outline-none artboard-scroll"
      style:width="{width}px"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 id={headingId} class="text-base font-bold text-ink-900">{title}</h2>
        <button
          type="button"
          data-close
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
