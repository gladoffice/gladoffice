<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import type { TiptapEditorHTMLElement } from '@tiptap/core'

  let {
    label,
    lang,
    class: className = '',
    onClose,
    children,
    returnFocus,
  }: {
    label: string
    lang: Lang
    class?: string
    onClose: () => void
    children: Snippet
    returnFocus?: HTMLElement | null
  } = $props()
  /**
   * Focus goes back to a document through its editor, which writes its selection into the page
   * with the focus: the browser alone puts the caret at the start of the text, and ProseMirror
   * takes that caret as the selection when the user clicked in the text less than 300 ms ago.
   */
  function refocus(opener: HTMLElement) {
    const view = (opener as TiptapEditorHTMLElement).editor?.view
    if (view && view.dom === opener && !view.isDestroyed) view.focus()
    else opener.focus({ preventScroll: true })
  }
</script>

<!-- A native modal <dialog> (@gladoffice/ui/modal, quality.md, Web platform): Tab stays
     inside, the page behind is inert, Escape closes it and neither reaches the editor's
     shortcuts. A control the dialog focused itself keeps the focus; otherwise its first
     control takes it. A press on the backdrop closes it. It takes the shared dialog frame
     (title bar with the close button, `gladoffice-dialog`; the footer is each dialog's
     `gladoffice-dialog-actions`) and its native controls the shared form look
     (`gladoffice-form`), docs/spec/shell.md, UI consistency. -->
<!-- svelte-ignore a11y_no_redundant_roles -->
<dialog
  class={`modal gladoffice-dialog gladoffice-form ${className}`}
  use:modal={{ onClose: () => onClose(), returnFocus, refocus }}
  role="dialog"
  aria-modal="true"
  aria-label={label}
  tabindex="-1"
  onmousedown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title">{label}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={translate(lang, 'appClose')}
      onclick={() => onClose()}
    ></button>
  </div>
  {@render children()}
</dialog>

<style>
  /* the browser's dialog box: 16px of the window stay around the frame (dialog-frame.css) */
  .modal {
    min-width: 0;
    max-height: calc(100% - 32px);
    margin: auto;
    overflow: auto;
  }

  @media (max-width: 540px) {
    .modal :global(.font-dialog-row),
    .modal :global(.pgnum-row),
    .modal :global(.dlg-tabs) {
      flex-wrap: wrap;
    }

    .modal :global(.font-dialog-row > label),
    .modal :global(.font-dialog-row > .select-field) {
      flex-basis: 120px;
    }

    .modal :global(.font-check) {
      white-space: normal;
    }

    .modal :global(.table-properties-grid) {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
