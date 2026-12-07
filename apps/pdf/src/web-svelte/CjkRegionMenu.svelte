<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CjkPreference } from '@/app/preferences/cjk-region';
  import { modal, onBackdrop } from '@gladoffice/ui/modal';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { t } from '@/app/i18n.svelte';

  let {
    preference,
    onPreference,
    onClose,
  }: {
    preference: CjkPreference;
    onPreference(preference: CjkPreference): void;
    onClose(): void;
  } = $props();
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
  <div class="field">
    <Select
      aria-label={t('file.cjkRegion')}
      value={preference}
      options={[
        { value: 'auto' as const, label: t('file.cjkAuto') },
        { value: 'SC' as const, label: t('file.cjkSC') },
        { value: 'TC' as const, label: t('file.cjkTC') },
        { value: 'JP' as const, label: t('file.cjkJP') },
      ]}
      onchange={(event) => onPreference(event.currentTarget.value as CjkPreference)}
    />
  </div>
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
  /* the shared Select's trigger as wide as the dialog, as the select was */
  .field {
    display: flex;
    flex-direction: column;
  }
</style>
