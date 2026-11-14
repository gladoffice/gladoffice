<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { documentStore } from '@/app/stores/documentStore';
  import { t, watch } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  import { uiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
  const document = watch(documentStore);
  const needsOwner = $derived.by(() => {
    void document.current;
    return protectActions.needsOwnerPassword();
  });
  let password = $state('');
  const submit = async () => {
    const ok = await protectActions.removeSecurity(needsOwner ? password : undefined);
    if (ok) uiStore.getState().toast('success', t('dialogs.removeSecurity.done'));
    onClose();
  };
</script>

<Modal
  title={t('dialogs.removeSecurity.title')}
  description={needsOwner
    ? t('dialogs.removeSecurity.needOwner')
    : t('dialogs.removeSecurity.body')}
  testId="remove-security-dialog"
  {onClose}
>
  {#if needsOwner}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label class={field}>
        <span class="label">{t('dialogs.removeSecurity.ownerPassword')}</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          type="password"
          autofocus
          data-testid="remove-security-password"
          class={input}
          bind:value={password}
        />
      </label>
    </form>
  {/if}
  <div class="actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={needsOwner && !password}
      onclick={submit}
      testId="remove-security-submit"
    >
      {t('dialogs.removeSecurity.submit')}
    </Button>
  </div>
</Modal>

<style>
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
