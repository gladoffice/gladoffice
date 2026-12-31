<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Every editor's toast (docs/spec/shell.md, One editor toast): transient feedback for
     user actions, a top-centre pill that fades out; the status bar stays the durable log.
     Shows what `showToast` (`@gladoffice/ui/toast-bus`) sends. A manual popover, so it
     shows over an open modal dialog. Colours come from the `--app-toast-*` tokens. -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { setToastEmitter, type ToastData, type ToastReport } from '../toast-bus'

  /** copyError: the error toast's Copy error details button; none without it */
  let { copyError }: { copyError?: ToastReport } = $props()
  let toast = $state.raw<ToastData | null>(null)
  // docs/spec/quality.md, Bug reports: an error toast offers Copy error details
  const reportable = $derived(toast?.kind === 'error' && !!copyError?.can(toast.error))
  let visible = $state(false)
  let pill = $state<HTMLElement>()
  let hideTimer = 0,
    clearTimer = 0,
    frame = 0
  const cancel = () => {
    window.clearTimeout(hideTimer)
    window.clearTimeout(clearTimer)
    window.cancelAnimationFrame(frame)
  }
  /** where the focus was before one of the toast's buttons took it */
  let before: HTMLElement | null = null
  const hide = (): void => {
    cancel()
    visible = false
    if (pill?.contains(document.activeElement)) before?.focus({ preventScroll: true })
    // keep the node through the fade-out
    clearTimer = window.setTimeout(() => (toast = null), 200)
  }
  /** the toast's time is over: it waits on while the pointer or the keyboard focus is on it */
  const expire = (): void => {
    // a touch browser keeps :hover on the last element tapped
    const hovered = pill?.matches(':hover') && matchMedia('(hover: hover)').matches
    if (hovered || pill?.querySelector(':focus-visible'))
      hideTimer = window.setTimeout(expire, 1000)
    else hide()
  }

  /**
   * Everything outside an open modal dialog is inert, the top layer included: the toast sits
   * inside the dialog while that is open, else its buttons take no press and a screen reader
   * does not hear it.
   */
  let home: Element | null = null
  /** counts the elements toasts are shown in: one that moved after it was heard is not used again */
  let element = $state(0)
  let heard = false
  /** this toast was painted once, so a screen reader has it, also while it fades out */
  let shown = false
  const place = (node: HTMLElement): void => {
    const document = node.ownerDocument
    const parent =
      document.activeElement?.closest('dialog[open]') ??
      [...document.querySelectorAll('dialog[open]')].at(-1) ??
      home
    if (!parent || parent === node.parentElement) return
    // a live region put into the page is announced again: once it was shown, it moves as plain
    // text, and the next toast gets an element of its own
    if (shown) {
      node.removeAttribute('role')
      heard = true
    }
    parent.append(node)
    node.showPopover()
  }
  function overDialogs(node: HTMLElement): () => void {
    home = node.parentElement
    node.showPopover()
    place(node)
    const watch = new MutationObserver(() => place(node))
    watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] })
    return () => {
      watch.disconnect()
      // Svelte takes away what stands between its own marks, which a moved toast left
      node.remove()
    }
  }

  // registered as the component starts, not on mount: a toast sent right after `mount()`
  // (an opened file's warnings) is not lost
  setToastEmitter((next) => {
    cancel()
    toast = next
    // shown again: on top of the top layer, over a modal opened since the last one
    if (pill) {
      // first out of a dialog just taken off the page, where a popover cannot show
      place(pill)
      pill.hidePopover()
      pill.showPopover()
    }
    if (heard) {
      heard = false
      element++
    }
    // Mount hidden first: transitions do not run on insertion, so the show class
    // lands a frame later for the fade and slide to play.
    visible = false
    shown = false
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => (visible = shown = true))
    })
    // an error with Copy error details or a toast with an action stays long enough to
    // reach the button
    const shownMs =
      next.duration ??
      (next.action
        ? 5000
        : next.kind === 'success'
          ? 2000
          : next.kind === 'error' && copyError?.can(next.error)
            ? 8000
            : 4000)
    hideTimer = window.setTimeout(expire, shownMs)
  })
  $effect(() => {
    if (toast?.stale?.()) untrack(hide)
  })
  onDestroy(() => {
    cancel()
    setToastEmitter(null)
  })
</script>

{#if toast}
  {@const { action } = toast}
  {#key element}
    <div
      bind:this={pill}
      class={['app-toast', toast.kind, action && 'has-action']}
      class:show={visible}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      popover="manual"
      onfocusin={(event) => {
        const from = event.relatedTarget
        if (!pill?.contains(from as Node | null)) before = from as HTMLElement | null
      }}
      {@attach overDialogs}
    >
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
      <span class="app-toast-text">{toast.text}</span>
      {#if action}
        <button
          type="button"
          class="app-toast-action"
          onclick={() => {
            hide()
            // still under the pointer while it fades out
            if (!toast?.stale?.()) action.onClick()
          }}>{action.label}</button
        >
      {/if}
      {#if reportable}
        <button
          type="button"
          class="app-toast-action"
          onclick={() => copyError?.copy(toast?.error ?? toast?.text)}>{copyError?.label}</button
        >
      {/if}
    </div>
  {/key}
{/if}

<style>
  .app-toast {
    /* the same dark pill in both themes; only its shadow deepens in the dark theme */
    --app-toast-bg: rgb(35 35 37 / 92%);
    --app-toast-error-bg: rgb(196 49 75 / 95%);
    --app-toast-ink: #fff;
    --app-toast-ok: #34c759;
    --app-toast-shadow: 0 4px 16px rgb(0 0 0 / 18%);
    position: fixed;
    /* the popover's own box (inset 0, margin auto, border, padding) gives way to the pill,
       right under the top bar, whose height the bar's stylesheet sets on the root
       (docs/spec/shell.md, Header › Height); a frame without the bar starts at its top */
    inset: var(--shell-bar-height, 0px) auto auto 50%;
    margin: 0;
    border: 0;
    overflow: visible;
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

  /* a toast with a button takes the pointer (the artboard's Undo) */
  .app-toast.has-action {
    pointer-events: auto;
  }

  /* notices raised together arrive one per line */
  .app-toast-text {
    white-space: pre-line;
  }

  .app-toast.show {
    opacity: 1;
    transform: translate(-50%, 0);
  }

  :global([data-theme='dark']) .app-toast {
    --app-toast-shadow: 0 4px 16px rgb(0 0 0 / 45%);
  }

  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme])) .app-toast {
      --app-toast-shadow: 0 4px 16px rgb(0 0 0 / 45%);
    }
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
