<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { PERMISSION } from '@/engine/pdfium/security';
  import { protectActions } from '@/app/protect/protectActions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const PERMS: { key: keyof typeof PERMISSION; label: string }[] = [
    { key: 'PRINT', label: 'print' },
    { key: 'PRINT_HIGH_QUALITY', label: 'printHighQuality' },
    { key: 'MODIFY', label: 'modify' },
    { key: 'ANNOTATE', label: 'annotate' },
    { key: 'FILL_FORMS', label: 'fillForms' },
    { key: 'COPY', label: 'copy' },
    { key: 'EXTRACT_ACCESSIBILITY', label: 'accessibility' },
    { key: 'ASSEMBLE', label: 'assemble' },
  ];
  let user = $state('');
  let userConfirm = $state('');
  let owner = $state('');
  let allowed = $state(['PRINT', 'PRINT_HIGH_QUALITY', 'COPY', 'EXTRACT_ACCESSIBILITY']);
  const mismatch = $derived(user !== userConfirm);
  const ready = $derived(!mismatch && (user.length > 0 || owner.length > 0));
  const submit = async () => {
    let permissions = 0;
    for (const p of PERMS) if (allowed.includes(p.key)) permissions |= PERMISSION[p.key];
    const ok = await protectActions.protect({
      userPassword: user,
      ownerPassword: owner,
      permissions,
    });
    if (!ok) return;
    showToast(t('dialogs.protect.done'), 'success');
    done();
  };
</script>

<Modal
  title={t('dialogs.protect.title')}
  description={t('dialogs.protect.body')}
  testId="protect-dialog"
  {onClose}
>
  <div class="pdf-fields">
    <label class={field}>
      <span class="pdf-label">{t('dialogs.protect.userPassword')}</span>
      <input type="password" data-autofocus data-testid="protect-user" class={input} bind:value={user} />
      <span class="pdf-hint">{t('dialogs.protect.userHint')}</span>
    </label>
    <label class={field}>
      <span class="pdf-label">{t('dialogs.protect.confirm')}</span>
      <input
        type="password"
        data-testid="protect-user-confirm"
        class={input}
        bind:value={userConfirm}
      />
    </label>
    {#if mismatch && userConfirm}
      <p class="error" role="alert">{t('dialogs.protect.mismatch')}</p>
    {/if}
    <label class={field}>
      <span class="pdf-label">{t('dialogs.protect.ownerPassword')}</span>
      <input type="password" data-testid="protect-owner" class={input} bind:value={owner} />
      <span class="pdf-hint">{t('dialogs.protect.ownerHint')}</span>
    </label>
    <div>
      <div class="heading">
        {t('dialogs.protect.permissions')}
      </div>
      <div class="perms">
        {#each PERMS as p (p.key)}
          <label class="choice">
            <input type="checkbox" value={p.key} bind:group={allowed} class="check" />
            {t(`dialogs.protect.perm.${p.label}`)}
          </label>
        {/each}
      </div>
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit} testId="protect-submit">
      {t('dialogs.protect.submit')}
    </Button>
  </div>
</Modal>

<style>
  .error {
    font-size: 12px;
    color: var(--danger);
  }

  .heading {
    margin-bottom: 0.25rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .perms {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 1rem;
    row-gap: 0.25rem;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .check {
    height: 0.875rem;
    width: 0.875rem;
  }
</style>
