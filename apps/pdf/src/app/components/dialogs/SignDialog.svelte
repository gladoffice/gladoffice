<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import type { Rect } from '@/engine/pdfium/links';
  import { protectActions, useSignStore } from '@/app/protect/protectActions';
  import { useUiStore } from '@/app/stores/uiStore';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { isSigned } from '@/app/document/saveDocument';
  import { readPermissions } from '@/engine/pdfium/security';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { field, input } from './form';
  import type { OpenedFile } from '@/platform';
  import { getPlatform } from '@/platform';
  import type { ValidationFiles } from '@/engine/sign/ltv';

  let { onClose, payload }: { onClose: () => void; payload?: Record<string, unknown> } = $props();
  const sign = watch(useSignStore);
  const view = watch(useViewStore);
  const document = watch(useDocumentStore);
  const id = $derived(sign.current.id);
  const doc = $derived(document.current.doc);
  const pageIndex = $derived(
    (payload?.pageIndex as number | undefined) ?? view.current.currentPage,
  );
  const rect = $derived(payload?.rect as Rect | undefined);
  let certify = $state(untrack(() => payload?.certify === true));
  let level = $state('2');
  let reason = $state('');
  let location = $state('');
  let file = $state.raw<OpenedFile | null>(null);
  let password = $state('');
  let loadError = $state<string | null>(null);
  let timestamp = $state(false);
  let timestampUrl = $state('');
  let validationData = $state.raw<ValidationFiles>();
  let submitting = $state(false);
  const canCertify = $derived(!doc || !isSigned(doc));
  const locked = $derived.by(() => {
    if (!doc) return false;
    try {
      return !readPermissions(doc).fillForms && !readPermissions(doc).modify;
    } catch {
      return false;
    }
  });
  const pick = async () => {
    const f = await protectActions.pickIdFile();
    if (f) {
      file = f;
      loadError = null;
    }
  };
  const load = () => {
    if (!file) return;
    try {
      protectActions.loadId(file, password);
      loadError = null;
      password = '';
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  };
  const submit = async () => {
    if (!id || submitting) return;
    submitting = true;
    try {
      const ok = await protectActions.sign({
        pageIndex,
        rect,
        reason: reason.trim() || undefined,
        location: location.trim() || undefined,
        timestampUrl: timestamp ? timestampUrl.trim() : undefined,
        validationData,
        certify: certify && canCertify ? (Number(level) as 1 | 2 | 3) : undefined,
      });
      if (ok) {
        useUiStore.getState().toast('success', t('dialogs.sign.done'));
        onClose();
      }
    } finally {
      submitting = false;
    }
  };
  const pickValidation = async () => {
    try {
      const files = await getPlatform().openFiles({
        multiple: true,
        filters: [
          { name: 'Validation data (DER)', extensions: ['cer', 'der', 'crt', 'crl', 'ocsp'] },
        ],
      });
      if (!files.length) return;
      const { parseValidationFiles } = await import('@/engine/sign/ltv');
      validationData = parseValidationFiles(files.map((f) => f.bytes));
      loadError = null;
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  };
</script>

<Modal
  {onClose}
  title={certify ? t('dialogs.sign.certifyTitle') : t('dialogs.sign.title')}
  width="md"
  testId="sign-dialog"
>
  <div class="flex flex-col gap-3">
    <div class="rounded border border-slate-200 bg-slate-50 p-3">
      <div class="mb-2 text-[12px] font-medium text-slate-700">{t('dialogs.sign.digitalId')}</div>
      {#if id}
        <div class="flex items-center justify-between gap-2 text-[13px]">
          <span class="min-w-0 flex-1 break-words" data-testid="sign-id-label">
            {sign.current.idLabel}
            {#if id.selfSigned}
              <span class="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">
                {t('dialogs.sign.selfSigned')}
              </span>
            {/if}
          </span>
          <Button onclick={() => useSignStore.getState().setId(null)}>
            {t('dialogs.sign.change')}
          </Button>
        </div>
      {:else}
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <Button onclick={pick} testId="sign-pick-id">
              {file ? file.name : t('dialogs.sign.chooseFile')}
            </Button>
            <input
              type="password"
              placeholder={t('dialogs.sign.idPassword')}
              bind:value={password}
              disabled={!file}
              data-testid="sign-id-password"
              onkeydown={(e) => e.key === 'Enter' && load()}
              class={[input, 'flex-1 basis-36']}
            />
            <Button onclick={load} disabled={!file} testId="sign-load-id">
              {t('dialogs.sign.load')}
            </Button>
          </div>
          {#if loadError}
            <p class="text-[12px] text-red-600">{loadError}</p>
          {/if}
          <button
            type="button"
            class="self-start text-[12px] text-blue-700 hover:underline"
            data-testid="sign-create-id"
            onclick={() => {
              onClose();
              useUiStore.getState().openDialog('createId', { then: 'sign', signPayload: payload });
            }}
          >
            {t('dialogs.sign.createNew')}
          </button>
        </div>
      {/if}
    </div>
    <p class="text-[12px] text-slate-600">
      {rect ? t('dialogs.sign.visible') : t('dialogs.sign.invisible')}
    </p>
    <label class="flex items-center gap-2 text-[13px] text-slate-700">
      <input type="checkbox" bind:checked={timestamp} class="h-3.5 w-3.5" />
      {t('signatures.addTimestamp')}
    </label>
    {#if timestamp}
      <label class={field}>
        <span class="mb-1 block">{t('signatures.timestampServer')} </span>
        <input class={input} bind:value={timestampUrl} placeholder="https://" />
        <p class="mt-1 text-[11px] text-slate-500">{t('signatures.timestampHelp')}</p>
      </label>
    {/if}
    <div class="flex items-center gap-2 text-[12px]">
      <Button onclick={pickValidation}>{t('signatures.addValidationData')}</Button>
      {#if validationData}
        <span>
          {validationData.certificates.length +
            validationData.crls.length +
            validationData.ocsps.length}
          {t('signatures.evidenceFiles')}
        </span>
        <Button
          onclick={() => {
            validationData = undefined;
          }}
        >
          {t('common.clear')}
        </Button>
      {/if}
    </div>
    <p class="text-[11px] text-slate-500">{t('signatures.validationHelp')}</p>
    {#if id && loadError}
      <p role="alert" class="text-[12px] text-red-600">{loadError}</p>
    {/if}
    <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      <label class={[field, 'flex-1']}>
        <span class="mb-1 block">{t('dialogs.sign.reason')} </span>
        <input class={input} bind:value={reason} data-testid="sign-reason" />
      </label>
      <label class={[field, 'flex-1']}>
        <span class="mb-1 block">{t('dialogs.sign.location')} </span>
        <input class={input} bind:value={location} />
      </label>
    </div>
    {#if canCertify}
      <div class="flex flex-col gap-2">
        <label class="flex items-center gap-2 text-[13px] text-slate-700">
          <input
            type="checkbox"
            bind:checked={certify}
            data-testid="sign-certify"
            class="h-3.5 w-3.5"
          />
          {t('dialogs.sign.certify')}
        </label>
        {#if certify}
          <label class={field}>
            <span class="mb-1 block">{t('dialogs.sign.allowed')} </span>
            <select class={input} bind:value={level}>
              {#each ['1', '2', '3'] as v}
                <option value={v}>
                  {t(`dialogs.sign.level${v}`)}
                </option>
              {/each}
            </select>
          </label>
        {/if}
      </div>
    {:else}
      <p class="text-[12px] text-slate-500">{t('dialogs.sign.alreadySigned')}</p>
    {/if}
    {#if locked}
      <p class="text-[12px] text-amber-700">{t('dialogs.sign.locked')}</p>
    {/if}
  </div>
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={!id || submitting || (timestamp && !timestampUrl.trim())}
      onclick={submit}
      testId="sign-submit"
    >
      {certify ? t('dialogs.sign.certifySubmit') : t('dialogs.sign.submit')}
    </Button>
  </div>
</Modal>
