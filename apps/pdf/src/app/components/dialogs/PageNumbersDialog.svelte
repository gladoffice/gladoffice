<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, BASE14_OPTIONS, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { PageNumberPosition } from '@/engine/pdfium/decorations';
  import type { Base14 } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  let { onClose }: { onClose: () => void } = $props();
  const FORMATS = [
    '{page}',
    'Page {page}',
    'Page {page} of {total}',
    '{page} / {total}',
    '- {page} -',
  ];
  let position: PageNumberPosition = $state('bottom-center');
  let format = $state(FORMATS[0]!);
  let start = $state(1);
  let margin = $state(30);
  let font: Base14 = $state('Helvetica');
  let size = $state(10);
  let color = $state('#000000');
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages?.length || !format.trim()) return;
    await decorationActions.pageNumbers({
      position,
      format,
      start,
      margin,
      style: { font, size, color: hexToRgba(color) },
      pages,
    });
    onClose();
  };
  const positions = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ];
</script>

<Modal title={t('dialogs.pageNumbers.title')} width="md" {onClose}>
  <div class="column">
    <div class="grid-box">
      <label class={field}>
        <span class="text">{t('dialogs.pageNumbers.position')}</span>
        <select class={input} bind:value={position}>
          {#each positions as option}
            <option value={option}>
              {t(`dialogs.pageNumbers.${option}`)}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.pageNumbers.format')}</span>
        <input list="page-number-formats" class={input} bind:value={format} />
        <datalist id="page-number-formats">
          {#each FORMATS as f (f)}
            <option value={f}></option>
          {/each}
        </datalist>
        <span class="label-text">
          {t('dialogs.headerFooter.macros')}
        </span>
      </label>
    </div>
    <div class="column-grid-box">
      <label class={[field, 'label']}>
        <span class="text">{t('dialogs.text.font')}</span>
        <select class={input} bind:value={font}>
          {#each BASE14_OPTIONS as option (option.value)}
            <option value={option.value}>
              {option.label}
            </option>
          {/each}
        </select>
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.text.size')}</span>
        <NumberInput min={4} max={72} bind:value={size} />
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.text.color')}</span>
        <input type="color" bind:value={color} class="color-input" />
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.headerFooter.margin')}</span>
        <NumberInput min={0} max={200} bind:value={margin} />
      </label>
    </div>
    <div class="grid-box">
      <label class={field}>
        <span class="text">{t('dialogs.headerFooter.start')}</span>
        <NumberInput min={0} bind:value={() => start, (n) => (start = Math.round(n))} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!pages?.length}
      onclick={submit}
      testId="page-numbers-submit"
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .grid-box {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .grid-box {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .label-text {
    margin-top: 0.25rem;
    display: block;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .column-grid-box {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .column-grid-box {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }

    .label {
      grid-column: span 2 / span 2;
    }
  }

  .color-input {
    height: 1.75rem;
    width: 3.5rem;
    cursor: pointer;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding: 0.125rem;
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
