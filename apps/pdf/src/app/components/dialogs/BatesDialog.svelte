<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { batesLabel } from '@/engine/pdfium/bates';
  import type { PageNumberPosition } from '@/engine/pdfium/decorations';
  import { decorationActions } from '@/app/document/decoration-actions';
  let { onClose }: { onClose: () => void } = $props();
  let start = $state(1);
  let digits = $state(6);
  let prefix = $state('');
  let suffix = $state('');
  let position: PageNumberPosition = $state('bottom-right');
  let margin = $state(24);
  let size = $state(10);
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const preview = $derived.by(() => {
    let first = '',
      last = '';
    try {
      first = batesLabel({ start, digits, prefix, suffix }, 0);
      last = batesLabel({ start, digits, prefix, suffix }, (pages?.length ?? 1) - 1);
    } catch {
      /* Disable invalid ranges. */
    }
    return { first, last };
  });
  const apply = async () => {
    if (!preview.first || !preview.last || !pages?.length) return;
    if (
      await decorationActions.bates({
        start,
        digits,
        prefix,
        suffix,
        position,
        margin,
        style: { font: 'Helvetica', size, color: { r: 0, g: 0, b: 0, a: 255 } },
        pages,
      })
    )
      onClose();
  };
</script>

<Modal title={t('bates.title')} width="md" testId="bates-dialog" {onClose}>
  <div class="body">
    <div class="pair">
      <label class={field}>
        <span class="caption">{t('bates.prefix')}</span>
        <input class={input} bind:value={prefix} />
      </label>
      <label class={field}>
        <span class="caption">{t('bates.suffix')}</span>
        <input class={input} bind:value={suffix} />
      </label>
    </div>
    <div class="pair">
      <label class={field}>
        <span class="caption">{t('bates.start')}</span>
        <NumberInput min={0} step={1} bind:value={start} />
      </label>
      <label class={field}>
        <span class="caption">{t('bates.digits')}</span>
        <NumberInput min={1} max={15} step={1} bind:value={digits} />
      </label>
    </div>
    <div class="pair">
      <label class={field}>
        <span class="caption">{t('dialogs.pageNumbers.position')}</span>
        <select class={input} bind:value={position}>
          {#each ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as option}
            <option value={option}>
              {t(`dialogs.pageNumbers.${option}`)}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="caption">{t('dialogs.headerFooter.margin')}</span>
        <NumberInput min={0} max={200} bind:value={margin} />
      </label>
    </div>
    <label class={field}>
      <span class="caption">{t('dialogs.text.size')}</span>
      <NumberInput min={4} max={72} bind:value={size} />
    </label>
    <PageScopeField bind:value={scope} />
    <p class="preview" data-testid="bates-preview">
      {preview.first} → {preview.last}
    </p>
  </div>
  <div class="actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!preview.first || !preview.last || !pages?.length}
      onclick={apply}
      testId="bates-submit"
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>

<style>
  :where(.body > :global(:not(:last-child))) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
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

  .preview {
    border-radius: 0.25rem;
    background-color: var(--surface-subtle);
    padding: 0.5rem;
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 13px;
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
