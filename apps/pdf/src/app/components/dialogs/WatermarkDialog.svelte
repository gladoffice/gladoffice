<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, BASE14_OPTIONS, defaultScope, hexToRgba, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import ImagePicker from './ImagePicker.svelte';
  import NumberInput from './NumberInput.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import type { WatermarkSpec } from '@/engine/pdfium/decorations';
  import type { Base14, ImageSource } from '@/engine/pdfium/objects';
  import { decorationActions } from '@/app/document/decoration-actions';
  import { decorationOperation } from './decoration-operation.svelte';
  let { onClose }: { onClose: () => void } = $props();
  const operation = decorationOperation(() => onClose());
  let kind: 'text' | 'image' = $state('text');
  let text = $state('CONFIDENTIAL');
  let image: ImageSource | null = $state.raw(null);
  let font: Base14 = $state('Helvetica-Bold');
  let size = $state(60);
  let color = $state('#808080');
  let opacity = $state(30);
  let rotation = $state(45);
  let scale = $state(50);
  let position: WatermarkSpec['position'] = $state('center');
  let behind = $state(false);
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const ready = $derived(!!pages?.length && (kind === 'text' ? !!text.trim() : !!image));
  const submit = () => {
    if (!pages) return;
    void operation.submit((guard) =>
      decorationActions.watermark(
        {
          kind,
          text,
          image: image ?? undefined,
          style: { font, size, color: hexToRgba(color) },
          opacity: opacity / 100,
          rotation,
          scale: scale / 100,
          position,
          pages,
          behind,
        },
        guard,
      ),
    );
  };
</script>

<Modal title={t('dialogs.watermark.title')} width="md" onClose={operation.close}>
  <div class="flex flex-col gap-3">
    <div class="flex gap-4">
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="wm" value="text" bind:group={kind} class="h-3.5 w-3.5" />
        {t('dialogs.watermark.text')}
      </label>
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="radio" name="wm" value="image" bind:group={kind} class="h-3.5 w-3.5" />
        {t('dialogs.watermark.image')}
      </label>
    </div>
    {#if kind === 'text'}
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.textLabel')}</span>
        <input data-testid="watermark-text" class={input} bind:value={text} />
      </label>
      <div class="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
        <label class={[field, 'col-span-2']}>
          <span class="mb-1 block">{t('dialogs.text.font')}</span>
          <select class={input} bind:value={font}>
            {#each BASE14_OPTIONS as option (option.value)}
              <option value={option.value}>
                {option.label}
              </option>
            {/each}
          </select>
        </label>
        <label class={field}>
          <span class="mb-1 block">{t('dialogs.text.size')}</span>
          <NumberInput min={6} max={300} bind:value={size} />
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
    {:else}
      <ImagePicker label={t('dialogs.watermark.imageFile')} bind:value={image} />
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.scale')}</span>
        <NumberInput min={5} max={100} bind:value={scale} />
      </label>
    {/if}
    <div class="grid grid-cols-1 gap-2 min-[640px]:grid-cols-3">
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} bind:value={opacity} />
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.rotation')}</span>
        <NumberInput min={-180} max={180} bind:value={rotation} />
      </label>
      <label class={field}>
        <span class="mb-1 block">{t('dialogs.watermark.position')}</span>
        <select class={input} bind:value={position}>
          {#each ['center', 'tile', 'top', 'bottom'] as option}
            <option value={option}>
              {t(`dialogs.watermark.${option}`)}
            </option>
          {/each}
        </select>
      </label>
    </div>
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="checkbox" bind:checked={behind} class="h-3.5 w-3.5" />
      {t('dialogs.watermark.behind')}
    </label>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={operation.close}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!ready || !operation.current || operation.pending}
      onclick={submit}
      testId="watermark-submit"
    >
      {t('common.apply')}
    </Button>
  </div>
</Modal>
