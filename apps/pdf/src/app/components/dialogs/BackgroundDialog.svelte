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
  <div class="fields">
    <div class="pair">
      <label class="option">
        <input type="checkbox" bind:checked={useColor} class="checkbox" />
        {t('dialogs.background.useColor')}
      </label>
      <label class={field}>
        <span class="caption">{t('dialogs.text.color')}</span>
        <input type="color" bind:value={color} class="swatch" />
      </label>
    </div>
    <ImagePicker label={t('dialogs.background.image')} bind:value={image} />
    <div class="pair">
      <label class={field}>
        <span class="caption">{t('dialogs.background.fit')}</span>
        <select class={input} bind:value={fit}>
          <option value="fit">{t('dialogs.background.fitKeep')}</option>
          <option value="fill">{t('dialogs.background.fitStretch')}</option>
        </select>
      </label>
      <label class={field}>
        <span class="caption">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} bind:value={opacity} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit}>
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

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox {
    height: 0.875rem;
    width: 0.875rem;
  }

  .caption {
    margin-bottom: 0.25rem;
    display: block;
  }

  .swatch {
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

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
