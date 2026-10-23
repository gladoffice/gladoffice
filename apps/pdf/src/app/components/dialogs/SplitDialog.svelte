<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { parsePageRanges } from '@/engine/pdfium/pages';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { pageActions } from '@/app/document/pageActions';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(useDocumentStore);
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
  <div class="flex flex-col gap-3">
    <span class="flex items-center gap-2">
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="split" value="every" bind:group={mode} class="h-3.5 w-3.5" />
        {t('dialogs.split.every')}
      </label>
      <NumberInput
        min={1}
        max={pageCount}
        class="w-20"
        disabled={mode !== 'every'}
        bind:value={() => every, (n) => (every = Math.max(1, Math.round(n)))}
      />
      <span class="text-[13px] text-slate-600">{t('dialogs.split.pages')}</span>
    </span>
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="radio" name="split" value="ranges" bind:group={mode} class="h-3.5 w-3.5" />
      {t('dialogs.split.ranges')}
    </label>
    {#if mode === 'ranges'}
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.split.rangesLabel')}</span>
        <input placeholder="1-3; 4-6; 7-" class={input} bind:value={ranges} />
        <span class="mt-1 block text-[11px] text-slate-400">{t('dialogs.split.rangesHint')}</span>
      </label>
    {/if}
    <p class="text-[12px] text-slate-500">{t('dialogs.split.zipNote')}</p>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={mode === 'ranges' && !rangesValid} onclick={submit}>
      {t('dialogs.split.submit')}
    </Button>
  </div>
</Modal>
