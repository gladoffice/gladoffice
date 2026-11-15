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
  <div class="fields">
    <div class="formats">
      {#each ['png', 'jpeg'] as value}
        <label class="choice">
          <input type="radio" name="fmt" {value} bind:group={format} class="radio" />
          {value.toUpperCase()}
        </label>
      {/each}
    </div>
    <label class={field}>
      <span class="label">{t('dialogs.toImages.resolution')}</span>
      <select class={input} bind:value={dpi}>
        <option value="72">{t('dialogs.toImages.dpi', { dpi: 72 })}</option>
        <option value="150">{t('dialogs.toImages.dpi', { dpi: 150 })}</option>
        <option value="300">{t('dialogs.toImages.dpi', { dpi: 300 })}</option>
      </select>
    </label>
    <PageScopeField bind:value={scope} />
  </div>
  <div class="actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!pages?.length} onclick={submit} testId="to-images-submit">
      {t('dialogs.toImages.submit')}
    </Button>
  </div>
</Modal>

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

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

  .label {
    margin-bottom: 0.25rem;
    display: block;
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
