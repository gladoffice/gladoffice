<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { certifiedWithoutChanges } from '@/engine/pdfium/signatures';
  import { t } from '@/web-svelte/reactive';
  import type { Rect } from '@/engine/pdfium/links';
  import { protectActions, signStore } from '@/app/protect/protectActions';
  import { uiStore } from '@/app/stores/uiStore';
  import { pageIndexOf } from '@/engine/pdfdoc/page-labels';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { isSigned } from '@/app/document/saveDocument';
  import { readPermissions } from '@/engine/pdfium/security';
  import { isPdfError } from '@/engine/errors';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { field, input } from './form';
  import type { OpenedFile } from '@/platform';
  import { getPlatform } from '@/platform';
  import type { ValidationFiles } from '@/engine/sign/ltv';

  let { onClose, payload }: { onClose: () => void; payload?: Record<string, unknown> } = $props();
  const done = whileMounted(() => onClose());
  const sign = signStore;
  const view = viewStore;
  const document = documentStore;
  const id = $derived(sign.current.id);
  const doc = $derived(document.current.doc);
  const pageIndex = $derived(
    doc && typeof payload?.pageObject === 'number'
      ? pageIndexOf(doc, payload.pageObject)
      : ((payload?.pageIndex as number | undefined) ?? view.current.currentPage),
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
  const noChanges = $derived(!!doc && certifiedWithoutChanges(doc));
  // The unlocked key lives only while this dialog is open (docs/spec/pdf-digital-signatures.md).
  let closed = false;
  onDestroy(() => {
    closed = true;
    signStore.getState().setId(null);
  });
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
  const load = async () => {
    if (!file) return;
    try {
      await protectActions.loadId(file, password);
      if (closed) signStore.getState().setId(null);
      loadError = null;
      password = '';
    } catch (e) {
      // the library's own words are English: the dialog says it in the UI language
      loadError = isPdfError(e, 'WRONG_PASSWORD')
        ? t('dialogs.password.wrong')
        : isPdfError(e, 'UNSUPPORTED_KEY')
          ? t('dialogs.error.unsupportedKey')
          : !isPdfError(e)
            ? t('dialogs.error.unexpected')
            : t('signatures.certificateUnreadable');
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
        showToast(t('dialogs.sign.done'), 'success');
        done();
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
  <div class="pdf-fields">
    <div class="identity">
      <div class="heading">{t('dialogs.sign.digitalId')}</div>
      {#if id}
        <div class="current">
          <span class="id-label" data-testid="sign-id-label">
            {sign.current.idLabel}
            {#if id.selfSigned}
              <span class="badge">
                {t('dialogs.sign.selfSigned')}
              </span>
            {/if}
          </span>
          <Button onclick={() => signStore.getState().setId(null)}>
            {t('dialogs.sign.change')}
          </Button>
        </div>
      {:else}
        <div class="stack">
          <div class="loader">
            <Button onclick={pick} testId="sign-pick-id">
              {file ? file.name : t('dialogs.sign.chooseFile')}
            </Button>
            <input
              type="password"
              placeholder={t('dialogs.sign.idPassword')}
              aria-label={t('dialogs.sign.idPassword')}
              bind:value={password}
              disabled={!file}
              data-testid="sign-id-password"
              onkeydown={(e) => e.key === 'Enter' && load()}
              class={[input, 'password']}
            />
            <Button onclick={load} disabled={!file} testId="sign-load-id">
              {t('dialogs.sign.load')}
            </Button>
          </div>
          {#if loadError}
            <p role="alert" class="error">{loadError}</p>
          {/if}
          <button
            type="button"
            class="create"
            data-testid="sign-create-id"
            onclick={() =>
              // takes this dialog's place; a close first would leave `payload` nothing to read
              uiStore.getState().openDialog('createId', { then: 'sign', signPayload: payload })}
          >
            {t('dialogs.sign.createNew')}
          </button>
        </div>
      {/if}
    </div>
    <p class="note">
      {rect ? t('dialogs.sign.visible') : t('dialogs.sign.invisible')}
    </p>
    <label class="choice">
      <input type="checkbox" bind:checked={timestamp} class="check" />
      {t('signatures.addTimestamp')}
    </label>
    {#if timestamp}
      <label class={field}>
        <span class="pdf-label">{t('signatures.timestampServer')} </span>
        <input class={input} bind:value={timestampUrl} placeholder="https://" />
        <p class="server-help">{t('signatures.timestampHelp')}</p>
      </label>
    {/if}
    <div class="evidence">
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
    <p class="help">{t('signatures.validationHelp')}</p>
    {#if id && loadError}
      <p role="alert" class="error">{loadError}</p>
    {/if}
    <div class="pdf-pair">
      <label class={[field, 'cell']}>
        <span class="pdf-label">{t('dialogs.sign.reason')} </span>
        <input class={input} bind:value={reason} data-testid="sign-reason" />
      </label>
      <label class={[field, 'cell']}>
        <span class="pdf-label">{t('dialogs.sign.location')} </span>
        <input class={input} bind:value={location} />
      </label>
    </div>
    {#if canCertify}
      <div class="stack">
        <label class="choice">
          <input type="checkbox" bind:checked={certify} data-testid="sign-certify" class="check" />
          {t('dialogs.sign.certify')}
        </label>
        {#if certify}
          <!-- the shared Select (docs/spec/shell.md, Selects are our own) -->
          <div class={field} data-testid="sign-level">
            <span class="pdf-label" aria-hidden="true">{t('dialogs.sign.allowed')} </span>
            <Select
              label={t('dialogs.sign.allowed')}
              bind:value={level}
              options={['1', '2', '3'].map((v) => ({
                value: v,
                label: t(`dialogs.sign.level${v}`),
              }))}
            />
          </div>
        {/if}
      </div>
    {:else}
      <p class="muted">{t('dialogs.sign.alreadySigned')}</p>
    {/if}
    {#if noChanges}
      <p role="alert" class="warning">{t('signatures.docMdp.1')}</p>
    {:else if locked}
      <p class="warning">{t('dialogs.sign.locked')}</p>
    {/if}
  </div>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      disabled={pageIndex < 0 ||
        !id ||
        submitting ||
        noChanges ||
        (timestamp && !timestampUrl.trim())}
      onclick={submit}
      testId="sign-submit"
    >
      {certify ? t('dialogs.sign.certifySubmit') : t('dialogs.sign.submit')}
    </Button>
  </div>
</Modal>

<style>
  /* flex: 1 from the old classes; no effect in the grid, kept for identical computed styles */
  .cell {
    flex: 1;
  }

  .identity {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface-subtle);
    padding: 0.75rem;
  }

  .heading {
    margin-bottom: 0.5rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .current {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 13px;
  }

  .id-label {
    min-width: 0;
    flex: 1;
    overflow-wrap: break-word;
  }

  .badge {
    margin-left: 0.5rem;
    border-radius: 0.25rem;
    background-color: var(--color-amber-100);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 11px;
    color: var(--color-amber-800);
  }

  .stack {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .loader {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .password {
    flex: 1;
    flex-basis: 9rem;
  }

  .error {
    font-size: 12px;
    color: var(--danger);
  }

  .create {
    align-self: flex-start;
    font-size: 12px;
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .create:hover {
      text-decoration-line: underline;
    }
  }

  .note {
    font-size: 12px;
    color: var(--text-secondary);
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

  .server-help {
    margin-top: 0.25rem;
    font-size: 11px;
    color: var(--text-muted);
  }

  .evidence {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 12px;
  }

  .help {
    font-size: 11px;
    color: var(--text-muted);
  }

  .muted {
    font-size: 12px;
    color: var(--text-muted);
  }

  .warning {
    font-size: 12px;
    color: var(--warning);
  }
</style>
