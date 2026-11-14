<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { field, input, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import ImagePicker from './ImagePicker.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { ImageSource } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  let { onClose }: { onClose: () => void } = $props();
  let useColor = $state(true);
  let color = $state('#fff7e0');
  let image: ImageSource | null = $state.raw(null);
  let fit: 'fit' | 'fill' = $state('fit');
  let opacity = $state(100);
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const ready = $derived(!!pages?.length && (useColor || !!image));
  const submit = async () => {
    if (!pages) return;
    await decorationActions.background({
      color: useColor ? hexToRgba(color) : undefined,
      image: image ?? undefined,
      imageFit: fit,
      opacity: opacity / 100,
      pages,
    });
    onClose();
  };
</script>

<Modal title={t('dialogs.background.title')} width="md" {onClose}>
  <div class="column">
    <div class="grid-box">
      <label class="label">
        <input type="checkbox" bind:checked={useColor} class="checkbox-input" />
        {t('dialogs.background.useColor')}
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.text.color')}</span>
        <input type="color" bind:value={color} class="color-input" />
      </label>
    </div>
    <ImagePicker label={t('dialogs.background.image')} bind:value={image} />
    <div class="grid-box">
      <label class={field}>
        <span class="text">{t('dialogs.background.fit')}</span>
        <select class={input} bind:value={fit}>
          <option value="fit">{t('dialogs.background.fitKeep')}</option>
          <option value="fill">{t('dialogs.background.fitStretch')}</option>
        </select>
      </label>
      <label class={field}>
        <span class="text">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} bind:value={opacity} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit}>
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

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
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
