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
  const option = 'option';
</script>

<Modal
  title={t('dialogs.extractImages.title')}
  width="md"
  testId="extract-images-dialog"
  {onClose}
>
  <div class="column">
    <PageScopeField bind:value={scope} />
    <label class={option}>
      <input
        type="checkbox"
        bind:checked={skipSmall}
        data-testid="extract-images-skip-small"
        class="extract-images-skip-small"
      />
      {t('dialogs.extractImages.skipSmall')}
    </label>
    <label class={option}>
      <input
        type="checkbox"
        bind:checked={dedupe}
        data-testid="extract-images-dedupe"
        class="extract-images-skip-small"
      />
      {t('dialogs.extractImages.dedupe')}
    </label>
    <fieldset class="fieldset">
      <legend class="legend">{t('dialogs.extractImages.format')}</legend>
      <div class="row">
        {#each ['original', 'png'] as const as value (value)}
          <label class={option}>
            <input
              type="radio"
              name="extract-images-format"
              {value}
              bind:group={format}
              data-testid={`extract-images-format-${value}`}
              class="extract-images-skip-small"
            />
            {t(`dialogs.extractImages.${value}`)}
          </label>
        {/each}
      </div>
    </fieldset>
  </div>
  <div class="row-2">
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

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .extract-images-skip-small {
    height: 0.875rem;
    width: 0.875rem;
  }

  .fieldset {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    padding: 0.5rem;
  }

  .legend {
    padding-inline: 0.25rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    column-gap: 1rem;
    row-gap: 0.25rem;
  }

  .row-2 {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }
</style>
