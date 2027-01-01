<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A preview of content the app did not write that runs its own scripts: an SVG's scripts
     (Run script preview) or an imported Lottie as lottie-web plays it (Preview original
     animation). The content runs only in a frame on the content origin, sandboxed, with no
     network (docs/spec/architecture.md, Outside content; svg-editor.md, Import safety). -->
<script lang="ts">
  import { contentFrame, type ContentPage } from '../content-frame'
  import { dialogFrameStyles } from '../dialog-frame-styles'
  import { modal, onBackdrop } from '../modal'

  let {
    title,
    closeLabel,
    page,
    message,
    onClose,
  }: {
    title: string
    closeLabel: string
    /** the content origin's page that plays it */
    page: Extract<ContentPage, 'svg-run' | 'lottie'>
    /** what the page gets: `{ html }` for an SVG, `{ animation }` for a Lottie */
    message: Record<string, unknown>
    onClose: () => void
  } = $props()

  let close = $state<HTMLButtonElement>()
  let frame = $state<HTMLIFrameElement>()
  /** after the key: Firefox gives a frame no focus while it handles one */
  const focusFrame = () => setTimeout(() => frame?.focus())
  /**
   * Not left to the browser: a frame of another process can take the focus after the dialog has
   * looked where it went (`wrapTab`), which would bring it back to the button.
   */
  const intoFrame = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.shiftKey) return
    event.preventDefault()
    focusFrame()
  }
  /**
   * The dialog's last Tab stop, which holds the focus for no longer than this: Tab out of the
   * frame arrives here and goes on to the close button; Shift+Tab from that button, which
   * `wrapTab` sends to the last stop, goes on into the frame. The page around a frame of
   * another origin sees no key pressed in it.
   */
  const passOn = (event: FocusEvent) =>
    event.relatedTarget === close ? focusFrame() : close?.focus()
</script>

<dialog
  use:modal={onClose}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog content-preview"
  aria-modal="true"
  aria-label={title}
  tabindex="-1"
  data-content-preview={page}
  onmousedown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title">{title}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      data-autofocus
      bind:this={close}
      aria-label={closeLabel}
      onclick={onClose}
      onkeydown={intoFrame}
    ></button>
  </div>
  <iframe
    class="content-preview-frame"
    {title}
    bind:this={frame}
    {@attach contentFrame(page, message)}
  ></iframe>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <span tabindex="0" aria-hidden="true" onfocus={passOn}></span>
</dialog>

<style>
  .content-preview {
    width: min(90vw, 960px);
  }
  .content-preview-frame {
    display: block;
    width: 100%;
    height: min(70vh, 640px);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .content-preview-frame:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
