<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Transient feedback for user actions (save and the like): a fixed top-centre pill
     that fades out; the status bar stays the durable log. Shows what `showToast`
     (`@gladoffice/ui/toast-bus`) sends. Colours come from the app's `--app-toast-*` tokens. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { setToastEmitter, type ToastData } from '../toast-bus'

  /** copyErrorLabel: the error toast's Copy error details button */
  let { copyErrorLabel }: { copyErrorLabel: string } = $props()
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
      // Mount hidden first: transitions do not run on insertion, so the show class
      // lands a frame later for the fade and slide to play.
      visible = false
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => (visible = true))
      })
      // an error with Copy error details stays long enough to reach the button
      const shownMs =
        next.kind === 'success' ? 2000 : next.kind === 'error' && canCopyEditorError() ? 8000 : 4000
      hideTimer = window.setTimeout(() => (visible = false), shownMs)
      // keep the node through the fade-out
      clearTimer = window.setTimeout(() => (toast = null), shownMs + 200)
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
        onclick={() => copyEditorError(toast?.error ?? toast?.text)}>{copyErrorLabel}</button
      >
    {/if}
  </div>
{/if}

<style>
  .app-toast {
    position: fixed;
    top: 64px;
    left: 50%;
    transform: translate(-50%, -8px);
    z-index: 2000;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    border-radius: 8px;
    background: var(--app-toast-bg);
    color: var(--app-toast-ink);
    font-size: 13px;
    box-shadow: var(--app-toast-shadow);
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 0.18s ease,
      transform 0.18s ease;
    /* as wide as its text; a long one wraps inside the window, 16 px from each side
       (docs/spec/shell.md, Notices › Editor toasts wrap) */
    box-sizing: border-box;
    width: max-content;
    max-width: min(calc(100vw - 32px), 720px);
    overflow-wrap: anywhere;
  }

  .app-toast.show {
    opacity: 1;
    transform: translate(-50%, 0);
  }

  .app-toast.error {
    background: var(--app-toast-error-bg);
  }

  /* Copy error details (docs/spec/quality.md, Bug reports): the one clickable part */
  .app-toast-action {
    flex: none;
    pointer-events: auto;
    cursor: pointer;
    padding: 2px 8px;
    border: 1px solid currentcolor;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font: inherit;
  }

  .app-toast-icon {
    width: 16px;
    height: 16px;
    flex: none;
  }

  .app-toast.success .app-toast-icon {
    color: var(--app-toast-ok);
  }
</style>
