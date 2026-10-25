<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Transient feedback for user actions (save and the like): a fixed top-centre
     pill that fades out. The status bar stays the durable log. -->
<script lang="ts">
  import { setToastEmitter, type ToastData } from '../renderer/toast-bus'
  import { t } from '../renderer/i18n/locale'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'

  let toast = $state<ToastData | null>(null)
  // docs/spec/quality.md, Bug reports: an error toast offers Copy error details
  const reportable = $derived(toast?.kind === 'error' && canCopyEditorError())
  let visible = $state(false)

  $effect(() => {
    let hideTimer: number | undefined
    let clearTimer: number | undefined
    let frame = 0
    setToastEmitter((next) => {
      window.clearTimeout(hideTimer)
      window.clearTimeout(clearTimer)
      window.cancelAnimationFrame(frame)
      toast = next
      // Mount hidden first: transitions do not run on insertion, so the show
      // class lands a frame later for the fade and slide to play.
      visible = false
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => (visible = true))
      })
      // an error with Copy error details stays long enough to reach the button
      const shownMs = next.kind === 'error' ? (canCopyEditorError() ? 8000 : 4000) : 2000
      hideTimer = window.setTimeout(() => (visible = false), shownMs)
      // keep the node through the fade-out
      clearTimer = window.setTimeout(() => (toast = null), shownMs + 200)
    })
    return () => {
      setToastEmitter(null)
      window.clearTimeout(hideTimer)
      window.clearTimeout(clearTimer)
      window.cancelAnimationFrame(frame)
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
      {#if toast.kind === 'success'}
        <path d="m8.2 12.3 2.6 2.6 5-5" />
      {:else}
        <path d="M12 7.5v5.3" />
        <path d="M12 16.4v.1" />
      {/if}
    </svg>
    {toast.text}
    {#if reportable}
      <button
        type="button"
        class="app-toast-action"
        onclick={() => copyEditorError(toast?.error ?? toast?.text)}
        >{t('appCopyErrorDetails')}</button
      >
    {/if}
  </div>
{/if}
