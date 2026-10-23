<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  import { useUiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  const count = protectActions.redactionCount();
  let rasterize = $state(false);
  const submit = async () => {
    const ok = await protectActions.applyRedactions(rasterize);
    if (ok) useUiStore.getState().toast('success', t('dialogs.applyRedactions.done', { count }));
    onClose();
  };
</script>

<Modal
  title={t('dialogs.applyRedactions.title')}
  description={count
    ? t('dialogs.applyRedactions.body', { count })
    : t('dialogs.applyRedactions.none')}
  testId="apply-redactions-dialog"
  {onClose}
>
  {#if count > 0}
    <div class="flex flex-col gap-3">
      <p class="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
        {t('dialogs.applyRedactions.warning')}
      </p>
      <label class="flex items-center gap-2 text-[13px] text-slate-700">
        <input
          type="checkbox"
          bind:checked={rasterize}
          data-testid="redact-rasterize"
          class="h-3.5 w-3.5"
        />
        {t('dialogs.applyRedactions.rasterize')}
      </label>
      <p class="text-[12px] text-slate-500">{t('dialogs.applyRedactions.rasterizeHint')}</p>
    </div>
  {/if}
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="danger"
      disabled={count === 0}
      onclick={submit}
      testId="apply-redactions-submit"
    >
      {t('dialogs.applyRedactions.submit')}
    </Button>
  </div>
</Modal>
