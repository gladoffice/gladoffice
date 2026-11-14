<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { documentStore } from '@/app/stores/documentStore';
  import { pageActions } from '@/app/document/pageActions';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(documentStore);
  const pageCount = $derived(document.current.pages.length);
  let mode: 'every' | 'ranges' = $state('every');
  let every = $state(1);
  let ranges = $state('');
  const parsed = $derived(
    ranges
      .split(/[;\n]/)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => parsePageRanges(r, pageCount)),
  );
  const rangesValid = $derived(parsed.length > 0 && parsed.every((r) => r !== null));
  const submit = async () => {
    const ok = await pageActions.split(
      mode === 'every' ? { every } : { ranges: parsed as number[][] },
    );
    if (ok) onClose();
  };
</script>

<Modal title={t('dialogs.split.title')} width="md" {onClose}>
  <div class="column">
    <span class="text">
      <label class="label">
        <input type="radio" name="split" value="every" bind:group={mode} class="radio-input" />
        {t('dialogs.split.every')}
      </label>
      <NumberInput
        min={1}
        max={pageCount}
        disabled={mode !== 'every'}
        bind:value={() => every, (n) => (every = Math.max(1, Math.round(n)))}
      />
      <span class="text-text">{t('dialogs.split.pages')}</span>
    </span>
    <label class="label">
      <input type="radio" name="split" value="ranges" bind:group={mode} class="radio-input" />
      {t('dialogs.split.ranges')}
    </label>
    {#if mode === 'ranges'}
      <label class={field}>
        <span class="label-text">{t('dialogs.split.rangesLabel')}</span>
        <input placeholder="1-3; 4-6; 7-" class={input} bind:value={ranges} />
        <span class="text-2">{t('dialogs.split.rangesHint')}</span>
      </label>
    {/if}
    <p class="column-text">{t('dialogs.split.zipNote')}</p>
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={mode === 'ranges' && !rangesValid} onclick={submit}>
      {t('dialogs.split.submit')}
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
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .text-text {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .label-text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .text-2 {
    margin-top: 0.25rem;
    display: block;
    font-size: 11px;
    color: var(--text-tertiary);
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
