<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { pageActions } from '@/app/document/pageActions';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  let { onClose }: { onClose: () => void } = $props();
  type Unit = 'pt' | 'mm' | 'in';
  const view = watch(viewStore);
  const document = watch(documentStore);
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
  <div class="fields">
    <div class="pair">
      <label class={field}>
        <span class="caption">{t('dialogs.crop.unit')}</span>
        <select class={input} bind:value={unit}>
          <option value="mm">mm</option>
          <option value="pt">pt</option>
          <option value="in">in</option>
        </select>
      </label>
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
            step={unit === 'pt' ? 1 : 0.5}
            data-testid={`crop-${k}`}
            bind:value={() => m[k], (n) => (m[k] = Math.max(0, n))}
          />
        </label>
      {/each}
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="actions">
    <Button onclick={reset}>{t('dialogs.crop.reset')}</Button>
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!valid} onclick={apply} testId="crop-submit">
      {t('common.apply')}
    </Button>
  </div>
</Modal>

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .pair {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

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

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
