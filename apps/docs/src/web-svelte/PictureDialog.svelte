<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import Dialog from './Dialog.svelte'
  let {
    label,
    lang,
    onClose,
    returnFocus,
    children,
    crop = false,
  }: {
    label: string
    lang: Lang
    onClose(): void
    returnFocus?: HTMLElement | null
    children: Snippet
    crop?: boolean
  } = $props()
</script>

<Dialog {label} {lang} {onClose} {returnFocus} class={`picture-dialog${crop ? ' crop-modal' : ''}`}>
  <div class="picture-content">{@render children()}</div>
</Dialog>

<style>
  :global(.modal.picture-dialog) {
    width: 580px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    box-sizing: border-box;
    overflow-y: auto;
  }
  .picture-content :global(.picture-preview) {
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 160px;
    border-radius: 4px;
    padding: 6px;
    box-sizing: border-box;
    overflow: hidden;
    background: repeating-conic-gradient(var(--canvas) 0% 25%, var(--surface) 0% 50%) 0 0 / 16px
      16px;
  }
  .picture-content :global(.picture-hint) {
    font-size: 12px;
    color: var(--text-muted);
    margin-top: 8px;
  }
  .picture-content :global(.picture-error) {
    color: var(--danger);
    background: var(--surface);
    padding: 4px 10px;
    border-radius: 4px;
  }
  .picture-content :global(.picture-loading) {
    color: var(--text-muted);
  }
</style>
