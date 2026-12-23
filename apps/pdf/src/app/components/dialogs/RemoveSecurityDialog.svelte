<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { documentStore } from '@/app/stores/documentStore';
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const document = documentStore;
  const needsOwner = $derived.by(() => {
    void document.current;
    return protectActions.needsOwnerPassword();
  });
  let password = $state('');
  const submit = async () => {
    const ok = await protectActions.removeSecurity(needsOwner ? password : undefined);
    if (!ok) return;
    showToast(t('dialogs.removeSecurity.done'), 'success');
    done();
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
        <span class="pdf-label">{t('dialogs.removeSecurity.ownerPassword')}</span>
        <input
          type="password"
          data-autofocus
          data-testid="remove-security-password"
          class={input}
          bind:value={password}
        />
      </label>
    </form>
  {/if}
  <div class="gladoffice-dialog-actions">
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
