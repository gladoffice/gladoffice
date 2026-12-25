<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { documentStore } from '@/app/stores/documentStore';
  import { pageActions } from '@/app/document/pageActions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const document = documentStore;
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
    if (ok) done();
  };
</script>

<Modal title={t('dialogs.split.title')} width="md" {onClose}>
  <div class="pdf-fields">
    <span class="every">
      <label class="choice">
        <input type="radio" name="split" value="every" bind:group={mode} class="radio" />
        {t('dialogs.split.every')}
      </label>
      <NumberInput
        min={1}
        max={pageCount}
        disabled={mode !== 'every'}
        aria-label={t('dialogs.split.every')}
        bind:value={() => every, (n) => (every = Math.max(1, Math.round(n)))}
      />
      <span class="unit">{t('dialogs.split.pages')}</span>
    </span>
    <label class="choice">
      <input type="radio" name="split" value="ranges" bind:group={mode} class="radio" />
      {t('dialogs.split.ranges')}
    </label>
    {#if mode === 'ranges'}
      <label class={field}>
        <span class="pdf-label">{t('dialogs.split.rangesLabel')}</span>
        <input placeholder="1-3; 4-6; 7-" class={input} bind:value={ranges} />
        <span class="pdf-hint">{t('dialogs.split.rangesHint')}</span>
      </label>
    {/if}
    <p class="note">{t('dialogs.split.zipNote')}</p>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={mode === 'ranges' && !rangesValid} onclick={submit}>
      {t('dialogs.split.submit')}
    </Button>
  </div>
</Modal>

<style>
  .every {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .radio {
    height: 0.875rem;
    width: 0.875rem;
  }

  .unit {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .note {
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
