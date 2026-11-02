<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { convertActions } from '@/app/convert/convertActions';
  let { onClose }: { onClose: () => void } = $props();
  let scope = $state(defaultScope('all'));
  let skipSmall = $state(true);
  let dedupe = $state(true);
  let format = $state<'original' | 'png'>('original');
  const pages = $derived(resolveScope(scope));
  const submit = async () => {
    if (!pages) return;
    onClose();
    await convertActions.extractImages(pages, { skipSmall, dedupe, format });
  };
  const option = 'flex items-center gap-2 text-[13px] text-slate-700';
</script>

<Modal
  title={t('dialogs.extractImages.title')}
  width="md"
  testId="extract-images-dialog"
  {onClose}
>
  <div class="flex flex-col gap-3">
    <PageScopeField bind:value={scope} />
    <label class={option}>
      <input
        type="checkbox"
        bind:checked={skipSmall}
        data-testid="extract-images-skip-small"
        class="h-3.5 w-3.5"
      />
      {t('dialogs.extractImages.skipSmall')}
    </label>
    <label class={option}>
      <input
        type="checkbox"
        bind:checked={dedupe}
        data-testid="extract-images-dedupe"
        class="h-3.5 w-3.5"
      />
      {t('dialogs.extractImages.dedupe')}
    </label>
    <fieldset class="rounded border border-slate-200 p-2">
      <legend class="px-1 text-[12px] text-slate-600">{t('dialogs.extractImages.format')}</legend>
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        {#each ['original', 'png'] as const as value (value)}
          <label class={option}>
            <input
              type="radio"
              name="extract-images-format"
              {value}
              bind:group={format}
              data-testid={`extract-images-format-${value}`}
              class="h-3.5 w-3.5"
            />
            {t(`dialogs.extractImages.${value}`)}
          </label>
        {/each}
      </div>
    </fieldset>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!pages?.length}
      onclick={submit}
      testId="extract-images-submit"
    >
      {t('dialogs.extractImages.submit')}
    </Button>
  </div>
</Modal>
