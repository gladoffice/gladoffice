<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { t } from '@/web-svelte/reactive';
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { field, selectField, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import NumberInput from './NumberInput.svelte';
  import ImagePicker from './ImagePicker.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { ImageSource } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const id = $props.id();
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
    const added = await decorationActions.background({
      color: useColor ? hexToRgba(color) : undefined,
      image: image ?? undefined,
      imageFit: fit,
      opacity: opacity / 100,
      pages,
    });
    if (added) done();
  };
</script>

<Modal title={t('dialogs.background.title')} width="md" {onClose}>
  <div class="pdf-fields">
    <div class="pdf-pair">
      <label class="option">
        <input type="checkbox" bind:checked={useColor} class="checkbox" />
        {t('dialogs.background.useColor')}
      </label>
      <div class={field}>
        <span class="caption">{t('dialogs.text.color')}</span>
        <ColorDropdown
          label={t('dialogs.text.color')}
          value={color}
          onPick={(hex) => {
            if (hex) color = hex;
          }}
        />
      </div>
    </div>
    <ImagePicker label={t('dialogs.background.image')} bind:value={image} />
    <div class="pdf-pair">
      <div class={selectField}>
        <span class="caption" id="{id}-fit">{t('dialogs.background.fit')}</span>
        <Select
          bind:value={fit}
          labelledby="{id}-fit"
          options={[
            { value: 'fit' as const, label: t('dialogs.background.fitKeep') },
            { value: 'fill' as const, label: t('dialogs.background.fitStretch') },
          ]}
        />
      </div>
      <label class={field}>
        <span class="caption">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} unit="%" bind:value={opacity} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit}>
      {t('common.apply')}
    </Button>
  </div>
</Modal>

<style>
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
</style>
