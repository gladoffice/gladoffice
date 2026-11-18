<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import './form.css';
  import { t, watch } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { COMPRESS_PRESETS as PRESETS, compressPdf } from '@/app/document/compress-action';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  function fmtSize(n: number): string {
    return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`;
  }
  const document = watch(documentStore);
  const size = $derived(document.current.file?.bytes.length ?? 0);
  let preset: keyof typeof PRESETS = $state('medium');
  let removeMeta = $state(false);
  let flatten = $state(false);
  const submit = async () => {
    const before = size;
    const ok = await compressPdf(preset, {
      removeMetadata: removeMeta,
      flattenAnnotations: flatten,
    });
    if (ok) {
      const after = documentStore.getState().file?.bytes.length ?? 0;
      uiStore
        .getState()
        .toast(
          'success',
          t('dialogs.compress.result', { before: fmtSize(before), after: fmtSize(after) }),
        );
    }
    onClose();
  };
</script>

<Modal
  title={t('dialogs.compress.title')}
  description={t('dialogs.compress.currentSize', { size: fmtSize(size) })}
  {onClose}
>
  <div class="options">
    {#each ['high', 'medium', 'low'] as value}
      <label class="option">
        <input
          type="radio"
          name="preset"
          {value}
          bind:group={preset}
          class="choice"
          data-command={`dialog.compress.${value}`}
        />
        {t(`dialogs.compress.${value}`)}
      </label>
    {/each}
    <div class="extras">
      <label class="option">
        <input
          type="checkbox"
          bind:checked={removeMeta}
          class="choice"
          data-command="dialog.compress.removeMetadata"
        />
        {t('dialogs.compress.removeMetadata')}
      </label>
      <label class="option">
        <input
          type="checkbox"
          bind:checked={flatten}
          class="choice"
          data-command="dialog.compress.flatten"
        />
        {t('dialogs.compress.flatten')}
      </label>
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" onclick={submit} command="dialog.compress">{t('dialogs.compress.submit')}</Button>
  </div>
</Modal>

<style>
  .options {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .choice {
    height: 0.875rem;
    width: 0.875rem;
  }

  .extras {
    margin-top: 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
</style>
