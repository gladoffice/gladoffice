<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { PERMISSION } from '@/engine/pdfium/security';
  import { protectActions } from '@/app/protect/protectActions';
  import { uiStore } from '@/app/stores/uiStore';
  let { onClose }: { onClose: () => void } = $props();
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
    if (ok) uiStore.getState().toast('success', t('dialogs.protect.done'));
    onClose();
  };
</script>

<Modal
  title={t('dialogs.protect.title')}
  description={t('dialogs.protect.body')}
  testId="protect-dialog"
  {onClose}
>
  <div class="column">
    <label class={field}>
      <span class="text">{t('dialogs.protect.userPassword')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input type="password" autofocus data-testid="protect-user" class={input} bind:value={user} />
      <span class="label-text">{t('dialogs.protect.userHint')}</span>
    </label>
    <label class={field}>
      <span class="text">{t('dialogs.protect.confirm')}</span>
      <input
        type="password"
        data-testid="protect-user-confirm"
        class={input}
        bind:value={userConfirm}
      />
    </label>
    {#if mismatch && userConfirm}
      <p class="column-text">{t('dialogs.protect.mismatch')}</p>
    {/if}
    <label class={field}>
      <span class="text">{t('dialogs.protect.ownerPassword')}</span>
      <input type="password" data-testid="protect-owner" class={input} bind:value={owner} />
      <span class="label-text">{t('dialogs.protect.ownerHint')}</span>
    </label>
    <div>
      <div class="box">
        {t('dialogs.protect.permissions')}
      </div>
      <div class="grid-box">
        {#each PERMS as p (p.key)}
          <label class="label">
            <input type="checkbox" value={p.key} bind:group={allowed} class="checkbox-input" />
            {t(`dialogs.protect.perm.${p.label}`)}
          </label>
        {/each}
      </div>
    </div>
  </div>
  <div class="row">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit} testId="protect-submit">
      {t('dialogs.protect.submit')}
    </Button>
  </div>
</Modal>

<style>
  .column {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .label-text {
    margin-top: 0.25rem;
    display: block;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .column-text {
    font-size: 12px;
    color: var(--danger);
  }

  .box {
    margin-bottom: 0.25rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .grid-box {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 1rem;
    row-gap: 0.25rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 13px;
    color: var(--text);
  }

  .checkbox-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .row {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
