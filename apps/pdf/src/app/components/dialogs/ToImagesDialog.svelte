<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { selectField, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { convertActions } from '@/app/convert/convertActions';
  import { confirmReplacedPdfFonts } from '@/app/convert/replacedFonts';
  import { editorStore } from '@/app/editor/editorSession';
  import { platform } from '@gladoffice/platform';
  let { onClose }: { onClose: () => void } = $props();
  const id = $props.id();
  let format: 'png' | 'jpeg' = $state('png');
  let dpi: '72' | '150' | '300' = $state('150');
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    // the pictures draw the fallback face: named first (font-embedding.md, 10)
    const agreed = await confirmReplacedPdfFonts(
      editorStore.getState().pages,
      (fonts, families) =>
        platform.dialogs.confirm(t('app.fontsReplacedAsk', { fonts }), {
          confirm: t('app.fontsReplacedContinue'),
          fonts: families,
        }),
      t('app.fontsSimilar'),
    );
    if (!agreed) return;
    await convertActions.toImages({ format, dpi: Number(dpi), pages });
  };
</script>

<Modal title={t('dialogs.toImages.title')} testId="to-images-dialog" {onClose}>
  <div class="pdf-fields">
    <div class="formats">
      {#each ['png', 'jpeg'] as value}
        <label class="choice">
          <input type="radio" name="fmt" {value} bind:group={format} class="radio" />
          {value.toUpperCase()}
        </label>
      {/each}
    </div>
    <div class={selectField}>
      <span class="pdf-label" id="{id}-dpi">{t('dialogs.toImages.resolution')}</span>
      <Select
        bind:value={dpi}
        labelledby="{id}-dpi"
        options={(['72', '150', '300'] as const).map((v) => ({
          value: v,
          label: t('dialogs.toImages.dpi', { dpi: Number(v) }),
        }))}
      />
    </div>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="to-images-submit">
      {t('dialogs.toImages.submit')}
    </Button>
  </div>
</Modal>

<style>
  .formats {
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

  .radio {
    height: 0.875rem;
    width: 0.875rem;
  }
</style>
