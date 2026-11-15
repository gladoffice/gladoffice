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
  <div class="fields">
    <div class="kinds">
      <label class="choice">
        <input type="radio" name="wm" value="text" bind:group={kind} class="tick" />
        {t('dialogs.watermark.text')}
      </label>
      <label class="choice">
        <input type="radio" name="wm" value="image" bind:group={kind} class="tick" />
        {t('dialogs.watermark.image')}
      </label>
    </div>
    {#if kind === 'text'}
      <label class={field}>
        <span class="label">{t('dialogs.watermark.textLabel')}</span>
        <input data-testid="watermark-text" class={input} bind:value={text} />
      </label>
      <div class="typeface">
        <label class={[field, 'wide']}>
          <span class="label">{t('dialogs.text.font')}</span>
          <select class={input} bind:value={font}>
            {#each BASE14_OPTIONS as option (option.value)}
              <option value={option.value}>
                {option.label}
              </option>
            {/each}
          </select>
        </label>
        <label class={field}>
          <span class="label">{t('dialogs.text.size')}</span>
          <NumberInput min={6} max={300} bind:value={size} />
        </label>
        <label class={field}>
          <span class="label">{t('dialogs.text.color')}</span>
          <input type="color" bind:value={color} class="color" />
        </label>
      </div>
    {:else}
      <ImagePicker label={t('dialogs.watermark.imageFile')} bind:value={image} />
      <label class={field}>
        <span class="label">{t('dialogs.watermark.scale')}</span>
        <NumberInput min={5} max={100} bind:value={scale} />
      </label>
    {/if}
    <div class="placement">
      <label class={field}>
        <span class="label">{t('dialogs.watermark.opacity')}</span>
        <NumberInput min={1} max={100} bind:value={opacity} />
      </label>
      <label class={field}>
        <span class="label">{t('dialogs.watermark.rotation')}</span>
        <NumberInput min={-180} max={180} bind:value={rotation} />
      </label>
      <label class={field}>
        <span class="label">{t('dialogs.watermark.position')}</span>
        <select class={input} bind:value={position}>
          {#each ['center', 'tile', 'top', 'bottom'] as option}
            <option value={option}>
              {t(`dialogs.watermark.${option}`)}
            </option>
          {/each}
        </select>
      </label>
    </div>
    <label class="choice">
      <input type="checkbox" bind:checked={behind} class="tick" />
      {t('dialogs.watermark.behind')}
    </label>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="actions">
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

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .kinds {
    display: flex;
    gap: 1rem;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .tick {
    height: 0.875rem;
    width: 0.875rem;
  }

  .label {
    margin-bottom: 0.25rem;
    display: block;
  }

  .typeface {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .typeface {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .wide {
    grid-column: span 2 / span 2;
  }

  .color {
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

  .placement {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (width >= 640px) {
    .placement {
      grid-template-columns: repeat(3, minmax(0, 1fr));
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
