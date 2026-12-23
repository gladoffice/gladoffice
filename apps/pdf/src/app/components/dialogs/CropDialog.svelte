<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { t } from '@/web-svelte/reactive';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { field, selectField, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  type Unit = 'pt' | 'mm' | 'in';
  const id = $props.id();
  const view = viewStore;
  const document = documentStore;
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
    const cropped = await pageActions.crop(pages, {
      top: m.top * f,
      right: m.right * f,
      bottom: m.bottom * f,
      left: m.left * f,
    });
    if (cropped) done();
  };
  const reset = async () => {
    if (!pages) return;
    if (await pageActions.clearCrop(pages)) done();
  };
</script>

<Modal title={t('dialogs.crop.title')} width="md" {onClose}>
  <div class="pdf-fields">
    <div class="pdf-pair">
      <div class={selectField}>
        <span class="caption" id="{id}-unit">{t('dialogs.crop.unit')}</span>
        <Select
          bind:value={unit}
          labelledby="{id}-unit"
          options={(['mm', 'pt', 'in'] as const).map((u) => ({ value: u, label: u }))}
        />
      </div>
      <div class="result">
        {t('dialogs.crop.result', { w: (w / f).toFixed(1), h: (h / f).toFixed(1), unit })}
      </div>
    </div>
    <div class="margins">
      {#each ['top', 'right', 'bottom', 'left'] as const as k (k)}
        <label class={field}>
          <span class="caption">{t(`dialogs.crop.${k}`)}</span>
          <NumberInput
            min={0}
            {unit}
            step={unit === 'pt' ? 1 : 0.5}
            data-testid={`crop-${k}`}
            bind:value={() => m[k], (n) => (m[k] = Math.max(0, n))}
          />
        </label>
      {/each}
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={reset}>{t('dialogs.crop.reset')}</Button>
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!valid} onclick={apply} testId="crop-submit">
      {t('common.apply')}
    </Button>
  </div>
</Modal>

<style>
  .caption {
    margin-bottom: 0.25rem;
    display: block;
  }

  .result {
    align-self: flex-end;
    font-size: 12px;
    color: var(--text-muted);
  }

  .margins {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .margins {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
</style>
