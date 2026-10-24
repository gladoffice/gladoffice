<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field, defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { convertActions } from '@/app/convert/convertActions';
  let { onClose }: { onClose: () => void } = $props();
  let format: 'png' | 'jpeg' = $state('png');
  let dpi: '72' | '150' | '300' = $state('150');
  let scope = $state(defaultScope('all'));
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    await convertActions.toImages({ format, dpi: Number(dpi), pages });
  };
</script>

<Modal title={t('dialogs.toImages.title')} testId="to-images-dialog" {onClose}>
  <div class="flex flex-col gap-3">
    <div class="flex gap-4">
      {#each ['png', 'jpeg'] as value}
        <label class="flex items-center gap-2 text-[13px] text-slate-700">
          <input type="radio" name="fmt" {value} bind:group={format} class="h-3.5 w-3.5" />
          {value.toUpperCase()}
        </label>
      {/each}
    </div>
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.toImages.resolution')}</span>
      <select class={input} bind:value={dpi}>
        <option value="72">{t('dialogs.toImages.dpi', { dpi: 72 })}</option>
        <option value="150">{t('dialogs.toImages.dpi', { dpi: 150 })}</option>
        <option value="300">{t('dialogs.toImages.dpi', { dpi: 300 })}</option>
      </select>
    </label>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="to-images-submit">
      {t('dialogs.toImages.submit')}
    </Button>
  </div>
</Modal>
