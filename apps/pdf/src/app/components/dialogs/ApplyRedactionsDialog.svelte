<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  import { uiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  const count = protectActions.redactionCount();
  let rasterize = $state(false);
  const submit = async () => {
    const ok = await protectActions.applyRedactions(rasterize);
    if (ok) uiStore.getState().toast('success', t('dialogs.applyRedactions.done', { count }));
    onClose();
  };
</script>

<Modal
  title={t('dialogs.applyRedactions.title')}
  description={count
    ? t('dialogs.applyRedactions.body', { count })
    : t('dialogs.applyRedactions.none')}
  testId="apply-redactions-dialog"
  {onClose}
>
  {#if count > 0}
    <div class="column">
      <p class="text">
        {t('dialogs.applyRedactions.warning')}
      </p>
      <label class="label">
        <input
          type="checkbox"
          bind:checked={rasterize}
          data-testid="redact-rasterize"
          class="redact-rasterize"
        />
        {t('dialogs.applyRedactions.rasterize')}
      </label>
      <p class="column-text">{t('dialogs.applyRedactions.rasterizeHint')}</p>
    </div>
  {/if}
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="danger"
      disabled={count === 0}
      onclick={submit}
      testId="apply-redactions-submit"
    >
      {t('dialogs.applyRedactions.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .text {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: oklch(87.9% 0.169 91.605);
    background-color: oklch(98.7% 0.022 95.277);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 12px;
    color: oklch(41.4% 0.112 45.904);
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .redact-rasterize {
    height: 0.875rem;
    width: 0.875rem;
  }

  .column-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
