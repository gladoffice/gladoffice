<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CjkPreference } from '@/app/preferences/cjk-region';
  import { modal, onBackdrop } from '@gladoffice/ui/modal';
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
</script>

<!-- the editors' shared modal contract (quality.md, Web platform); the list takes the focus -->
<dialog
  use:modal={() => onClose()}
  class="gladoffice-dialog"
  aria-labelledby={titleId}
  onclick={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose();
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id={titleId} class="gladoffice-dialog-title">{t('file.cjkRegion')}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('common.close')}
      onclick={onClose}
    ></button>
  </div>
  <select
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
    <button type="button" class="gladoffice-dialog-primary" onclick={onClose}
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
