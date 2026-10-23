<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  let { onClose }: { onClose: () => void } = $props();
  type Unit = 'pt' | 'mm' | 'in';
  const view = watch(useViewStore);
  const document = watch(useDocumentStore);
  const TO_PT: Record<Unit, number> = { pt: 1, mm: 72 / 25.4, in: 72 };
  const currentPage = $derived(view.current.currentPage);
  const current = $derived(document.current.pages[currentPage]);
  let scope = $state(defaultScope());
  let unit: Unit = $state('mm');
  let m = $state({ top: 0, right: 0, bottom: 0, left: 0 });
  const pages = $derived(resolveScope(scope));
  const f = $derived(TO_PT[unit]);
  const w = $derived(current ? current.width - (m.left + m.right) * f : 0);
  const h = $derived(current ? current.height - (m.top + m.bottom) * f : 0);
  const valid = $derived(!!pages?.length && w > 10 && h > 10);
  const apply = async () => {
    if (!pages) return;
    await pageActions.crop(pages, {
      top: m.top * f,
      right: m.right * f,
      bottom: m.bottom * f,
      left: m.left * f,
    });
    onClose();
  };
  const reset = async () => {
    if (!pages) return;
    await pageActions.clearCrop(pages);
    onClose();
  };
</script>

<Modal title={t('dialogs.crop.title')} width="md" {onClose}>
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.crop.unit')}</span>
        <select class={input} bind:value={unit}>
          <option value="mm">mm</option>
          <option value="pt">pt</option>
          <option value="in">in</option>
        </select>
      </label>
      <div class="text-[12px] text-slate-500 self-end">
        {t('dialogs.crop.result', { w: (w / f).toFixed(1), h: (h / f).toFixed(1), unit })}
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
      {#each ['top', 'right', 'bottom', 'left'] as const as k (k)}
        <label class={field}>
          <span class="mb-1 block">{t(`dialogs.crop.${k}`)}</span>
          <NumberInput
            min={0}
            step={unit === 'pt' ? 1 : 0.5}
            data-testid={`crop-${k}`}
            bind:value={() => m[k], (n) => (m[k] = Math.max(0, n))}
          />
        </label>
      {/each}
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={reset}>{t('dialogs.crop.reset')}</Button>
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!valid} onclick={apply} testId="crop-submit">
      {t('common.apply')}
    </Button>
  </div>
</Modal>
