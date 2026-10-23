<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { input, field } from './form';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { PERMISSION } from '@/engine/pdfium/security';
  import { protectActions } from '@/app/protect/protectActions';
  import { useUiStore } from '@/app/stores/uiStore';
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
    if (ok) useUiStore.getState().toast('success', t('dialogs.protect.done'));
    onClose();
  };
</script>

<Modal
  title={t('dialogs.protect.title')}
  description={t('dialogs.protect.body')}
  testId="protect-dialog"
  {onClose}
>
  <div class="flex flex-col gap-3">
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.protect.userPassword')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input type="password" autofocus data-testid="protect-user" class={input} bind:value={user} />
      <span class="mt-1 block text-[11px] text-slate-400">{t('dialogs.protect.userHint')}</span>
    </label>
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.protect.confirm')}</span>
      <input
        type="password"
        data-testid="protect-user-confirm"
        class={input}
        bind:value={userConfirm}
      />
    </label>
    {#if mismatch && userConfirm}
      <p class="text-[12px] text-red-600">{t('dialogs.protect.mismatch')}</p>
    {/if}
    <label class={field}>
      <span class="mb-1 block">{t('dialogs.protect.ownerPassword')}</span>
      <input type="password" data-testid="protect-owner" class={input} bind:value={owner} />
      <span class="mt-1 block text-[11px] text-slate-400">{t('dialogs.protect.ownerHint')}</span>
    </label>
    <div>
      <div class="mb-1 text-[12px] font-medium text-slate-700">
        {t('dialogs.protect.permissions')}
      </div>
      <div class="grid grid-cols-2 gap-x-4 gap-y-1">
        {#each PERMS as p (p.key)}
          <label class="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" value={p.key} bind:group={allowed} class="h-3.5 w-3.5" />
            {t(`dialogs.protect.perm.${p.label}`)}
          </label>
        {/each}
      </div>
    </div>
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" disabled={!ready} onclick={submit} testId="protect-submit">
      {t('dialogs.protect.submit')}
    </Button>
  </div>
</Modal>
