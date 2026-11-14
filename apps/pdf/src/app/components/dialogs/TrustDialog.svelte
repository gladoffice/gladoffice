<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch, lang } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { UserFacingError, errorMessage } from '@/app/error-message';
  import { getPlatform } from '@/platform';
  import {
    inspectCertificates,
    trustStore,
    type TrustedCertificate,
  } from '@/app/protect/trustStore';
  let { onClose }: { onClose: () => void } = $props();
  const trust = watch(trustStore);
  const certificates = $derived(trust.current.certificates);
  let pending: TrustedCertificate[] = $state.raw([]);
  let error = $state('');
  const pick = async () => {
    try {
      const files = await getPlatform().openFiles({
        multiple: true,
        filters: [{ name: 'X.509', extensions: ['pem', 'crt', 'cer', 'der'] }],
      });
      pending = (await Promise.all(files.map((f) => inspectCertificates(f.bytes)))).flat();
      error = '';
    } catch (e) {
      error = e instanceof UserFacingError ? e.message : t('signatures.certificateUnreadable');
    }
  };
</script>

{#snippet entry(c: TrustedCertificate)}
  <div>
    <div class="name">{c.name}</div>
    <div class="expires">
      {t('signatures.expires', { date: new Date(c.expires).toLocaleDateString(lang()) })}
    </div>
    <div class="fingerprint">
      SHA-256: {c.fingerprint.match(/../g)?.join(':')}
    </div>
  </div>
{/snippet}

<Modal title={t('signatures.trustStore')} width="md" testId="trust-dialog" {onClose}>
  <p class="help">{t('signatures.trustHelp')}</p>
  <div class="list">
    {#each certificates as c (c.fingerprint)}
      <div class="item">
        <div class="body">{@render entry(c)}</div>
        <Button onclick={() => trustStore.getState().remove(c.fingerprint)}>
          {t('common.remove')}
        </Button>
      </div>
    {/each}
    {#each pending as c (c.fingerprint)}
      <div class="pending">{@render entry(c)}</div>
    {/each}
  </div>
  {#if error}
    <p role="alert" class="alert">{error}</p>
  {/if}
  <div class="actions">
    <Button onclick={pick}>{t('signatures.importCertificates')}</Button>
    {#if !!pending.length}
      <Button
        variant="primary"
        onclick={() => {
          try {
            trustStore.getState().add(pending);
            pending = [];
          } catch (e) {
            error = errorMessage(e);
          }
        }}
      >
        {t('signatures.trustSelected')}
      </Button>
    {/if}
    <Button onclick={onClose}>{t('common.close')}</Button>
  </div>
</Modal>

<style>
  .name {
    font-weight: 500;
  }

  .expires {
    color: var(--text-muted);
  }

  .fingerprint {
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 10px;
    word-break: break-all;
  }

  .help {
    margin-bottom: 0.75rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .list {
    max-height: 340px;
    overflow: auto;
    font-size: 12px;
  }

  :where(.list > :global(:not(:last-child))) {
    margin-block-start: 0;
    margin-block-end: 0.5rem;
  }

  .item {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.5rem;
  }

  .body {
    min-width: 0;
    flex: 1;
  }

  .pending {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--accent);
    background-color: var(--accent-soft);
    padding: 0.5rem;
  }

  .alert {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }

  .actions {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
