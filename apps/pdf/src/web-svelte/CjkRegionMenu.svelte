<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CjkPreference } from '@/app/preferences/cjk-region';
  import { i18next } from '@/app/i18n';

  let {
    lang,
    preference,
    onPreference,
    onClose,
  }: {
    lang: string;
    preference: CjkPreference;
    onPreference(preference: CjkPreference): void;
    onClose(): void;
  } = $props();
  const t = $derived(i18next.getFixedT(lang));
  const titleId = $props.id();
  let dialog: HTMLDialogElement;
  let select: HTMLSelectElement;
  $effect(() => {
    dialog.showModal();
    select.focus();
    return () => dialog.close();
  });

  function close(): void {
    dialog.close();
    onClose();
  }
</script>

<dialog
  bind:this={dialog}
  class="gladoffice-dialog"
  aria-labelledby={titleId}
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
  onclick={(event) => {
    // The dialog's own padding is the dialog element too: only a click outside its box
    // is on the backdrop.
    const box = dialog.getBoundingClientRect();
    if (
      event.target === dialog &&
      (event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom)
    )
      close();
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id={titleId} class="gladoffice-dialog-title">{t('file.cjkRegion')}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('common.close')}
      onclick={close}
    ></button>
  </div>
  <select
    bind:this={select}
    aria-label={t('file.cjkRegion')}
    value={preference}
    onchange={(event) => onPreference(event.currentTarget.value as CjkPreference)}
  >
    <option value="auto">{t('file.cjkAuto')}</option>
    <option value="SC">{t('file.cjkSC')}</option>
    <option value="TC">{t('file.cjkTC')}</option>
    <option value="JP">{t('file.cjkJP')}</option>
  </select>
  <footer class="gladoffice-dialog-actions">
    <button type="button" class="gladoffice-dialog-primary" onclick={close}
      >{t('common.close')}</button
    >
  </footer>
</dialog>

<style>
  /* the card, the title bar and the footer are the shared dialog frame (dialog-frame.css) */
  dialog {
    width: min(22rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    margin: auto;
  }
  select {
    box-sizing: border-box;
    width: 100%;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text);
    background: var(--surface);
    font: inherit;
  }
</style>
