<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { defaultScope, resolveScope } from './form';
  import PageScopeField from './PageScopeField.svelte';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { convertActions } from '@/app/convert/convertActions';
  import { useUiStore } from '@/app/stores/uiStore';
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
      useUiStore.getState().toast('success', t('dialogs.extractText.copied'));
    } catch {
      /* clipboard blocked: the text stays visible for manual copying */
    }
  };
</script>

<Modal title={t('dialogs.extractText.title')} width="md" testId="extract-text-dialog" {onClose}>
  <div class="flex flex-col gap-3">
    {#if text === null}
      <PageScopeField bind:value={scope} />
    {:else}
      <textarea
        readonly
        value={text}
        data-testid="extract-text-output"
        class="h-64 w-full resize-y rounded border border-slate-300 p-2 font-mono text-[12px]"></textarea>
    {/if}
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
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
