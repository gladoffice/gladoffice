<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Batch convert dialog outside the editor (the Other viewers page; docs/spec/
     conversions.md, 4): a modal with the editor's dialog look, in the UI language. -->
<script lang="ts">
  import type { OfficeFile } from '@gladoffice/platform'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from '../i18n'
  import BatchDialog from './BatchDialog.svelte'

  let {
    lang,
    exportFile,
    close,
  }: {
    /** the UI language, read live */
    lang: () => string
    exportFile: (file: OfficeFile) => Promise<boolean>
    close: () => void
  } = $props()

  let strings = $state.raw<Strings>(en)
  const code = $derived(uiLang(lang()))
  $effect(() => {
    const wanted = code
    void stringsFor(wanted).then((next) => code === wanted && (strings = next))
  })
  const ctx = {
    t: (key: Key, params?: Record<string, string | number>) => text(strings, code, key, params),
  }

  let dialog: HTMLDialogElement
  $effect(() => dialog.showModal())
</script>

<dialog
  bind:this={dialog}
  class="pe-batch-modal"
  aria-label={ctx.t('batchConvert')}
  oncancel={(e) => (e.preventDefault(), close())}
  data-pe-batch-modal
>
  <BatchDialog {ctx} {close} {exportFile} />
</dialog>

<style>
  .pe-batch-modal {
    max-width: calc(100vw - 32px);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }
  .pe-batch-modal::backdrop {
    background: var(--color-bg-overlay);
  }
</style>
