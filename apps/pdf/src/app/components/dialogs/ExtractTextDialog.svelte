<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { convertActions } from '@/app/convert/convertActions';
  import { uiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  let scope = $state(defaultScope('all'));
  let text: string | null = $state(null);
  const pages = $derived(resolveScope(scope));
  const extract = async () => {
    if (!pages) return;
    text = await convertActions.text(pages);
  };
  const copy = async () => {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      uiStore.getState().toast('success', t('dialogs.extractText.copied'));
    } catch {
      /* clipboard blocked: the text stays visible for manual copying */
    }
  };
</script>

<Modal title={t('dialogs.extractText.title')} width="md" testId="extract-text-dialog" {onClose}>
  <div class="column">
    {#if text === null}
      <PageScopeField bind:value={scope} />
    {:else}
      <textarea
        readonly
        value={text}
        data-testid="extract-text-output"
        class="extract-text-output"></textarea>
    {/if}
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.close')}</Button>
    {#if text === null}
      <Button
        variant="primary"
        disabled={!pages?.length}
        onclick={extract}
        testId="extract-text-submit"
      >
        {t('dialogs.extractText.submit')}
      </Button>
    {:else}
      <Button onclick={() => void convertActions.toText(pages ?? undefined)}>
        {t('dialogs.extractText.save')}
      </Button>
      <Button variant="primary" onclick={copy} testId="extract-text-copy">
        {t('dialogs.extractText.copy')}
      </Button>
    {/if}
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .extract-text-output {
    height: 16rem;
    width: 100%;
    resize: vertical;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding: 0.5rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
    font-size: 12px;
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
