<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { setToastEmitter, type ToastData } from '@gladoffice/docs-core/components/toast-bus'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  let { lang = 'en' }: { lang?: Lang } = $props()
  let toast = $state.raw<ToastData | null>(null)
  // docs/spec/quality.md, Bug reports: an error toast offers Copy error details
  const reportable = $derived(toast?.kind === 'error' && canCopyEditorError())
  let visible = $state(false)
  onMount(() => {
    let hideTimer = 0,
      clearTimer = 0,
      frame = 0
    const cancel = () => {
      window.clearTimeout(hideTimer)
      window.clearTimeout(clearTimer)
      window.cancelAnimationFrame(frame)
    }
    setToastEmitter((next) => {
      cancel()
      toast = next
      visible = false
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          visible = true
        })
      })
      // an error with Copy error details stays long enough to reach the button
      const duration =
        next.kind === 'success' ? 2000 : next.kind === 'error' && canCopyEditorError() ? 8000 : 4000
      hideTimer = window.setTimeout(() => {
        visible = false
      }, duration)
      clearTimer = window.setTimeout(() => {
        toast = null
      }, duration + 200)
    })
    return () => {
      cancel()
      setToastEmitter(null)
    }
  })
</script>

{#if toast}
  <div class="app-toast {toast.kind}" class:show={visible} role="status">
    <svg
      class="app-toast-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      {#if toast.kind === 'success'}<path d="m8.2 12.3 2.6 2.6 5-5" />{:else}<path
          d="M12 7.5v5.3M12 16.4v.1"
        />{/if}
    </svg>
    {toast.text}
    {#if reportable}
      <button
        type="button"
        class="app-toast-action"
        onclick={() => copyEditorError(toast?.error ?? toast?.text)}
        >{translate(lang, 'appCopyErrorDetails')}</button
      >
    {/if}
  </div>
{/if}
