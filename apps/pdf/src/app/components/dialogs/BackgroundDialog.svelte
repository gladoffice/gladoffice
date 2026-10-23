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
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" bind:checked={useColor} class="h-3.5 w-3.5" />
        {t('dialogs.background.useColor')}
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.text.color')}</span>
        <input
          type="color"
          bind:value={color}
          class="h-7 w-14 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
        />
      </label>
    </div>
    <ImagePicker label={t('dialogs.background.image')} bind:value={image} />
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.background.fit')}</span>
        <select class={input} bind:value={fit}>
          <option value="fit">{t('dialogs.background.fitKeep')}</option>
          <option value="fill">{t('dialogs.background.fitStretch')}</option>
        </select>
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} bind:value={opacity} />
      </label>
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit}>
      {t('common.apply')}
    </Button>
  </div>
</Modal>
