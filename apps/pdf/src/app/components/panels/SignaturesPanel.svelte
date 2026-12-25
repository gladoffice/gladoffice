<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { BadgeCheck, CircleAlert, CircleX, ShieldCheck, TriangleAlert } from 'lucide';
  import { errorMessage } from '@/app/error-message';
  import { documentStore } from '@/app/stores/documentStore';
  import { protectActions } from '@/app/protect/protectActions';
  import { trustStore } from '@/app/protect/trustStore';
  import type { SignatureReport } from '@/engine/sign';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { lang, t } from '@/web-svelte/reactive';

  const document = documentStore;
  const trust = trustStore;
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  // a page edit (text, image) changes only its page's revision, and the bytes validated
  const pageRevisions = $derived(document.current.pageRevisions);
  const trusted = $derived(trust.current.certificates);
  let cache = $state.raw<{
    doc: typeof doc;
    revision: number;
    pageRevisions: number[];
    trusted: typeof trusted;
    reports: SignatureReport[];
    error?: string;
  } | null>(null);
  $effect(() => {
    const source = doc,
      version = revision,
      pages = pageRevisions,
      certificates = trusted;
    let cancelled = false;
    if (source)
      void protectActions
        .verifyDetailed()
        .then((reports) => {
          if (!cancelled)
            cache = {
              doc: source,
              revision: version,
              pageRevisions: pages,
              trusted: certificates,
              reports,
            };
        })
        .catch((e: unknown) => {
          if (!cancelled)
            cache = {
              doc: source,
              revision: version,
              pageRevisions: pages,
              trusted: certificates,
              reports: [],
              error: errorMessage(e),
            };
        });
    return () => {
      cancelled = true;
    };
  });
  const ready = $derived(
    cache?.doc === doc &&
      cache.revision === revision &&
      cache.pageRevisions === pageRevisions &&
      cache.trusted === trusted,
  );
  const reports = $derived(ready ? cache!.reports : []);
  const statusOf = (r: SignatureReport) =>
    !r.intact ? 'invalid' : !r.coversWholeDocument ? 'modified' : r.trusted ? 'valid' : 'untrusted';
</script>

{#if !doc}<div class="note">{t('panels.empty')}</div>
{:else if !ready}<div class="note">{t('signatures.verifying')}</div>
{:else if cache?.error}<div role="alert" class="alert">{cache.error}</div>
{:else if reports.length === 0}<div class="note">
    {t('signatures.none')}
  </div>
{:else}
  <div class="signatures" data-testid="signatures-panel">
    {#each reports as r (r.index)}
      {@const status = statusOf(r)}
      {@const warning = status === 'modified' || status === 'untrusted'}
      <div class="card" data-testid={`signature-${r.index}`} data-status={status}>
        <div class={['status', status === 'valid' ? 'valid' : warning ? 'warning' : 'invalid']}>
          <Icon
            icon={status === 'valid' ? ShieldCheck : warning ? TriangleAlert : CircleX}
            size={15}
          />
          <span>{t(`signatures.status.${status}`)}</span>
          {#if r.docMdp > 0}
            <span class="certified"
              ><Icon icon={BadgeCheck} size={12} /> {t('signatures.certified')}</span
            >
          {/if}
        </div>
        <div class="signer">{r.signer || t('signatures.unknownSigner')}</div>
        {#if r.signingTime}<div class="muted">
            {r.signingTime.toLocaleString(lang())}
          </div>{/if}
        {#if r.reason}<div class="reason">
            {t('signatures.reason', { reason: r.reason })}
          </div>{/if}
        <ul class="list">
          <li class="item">
            <Icon
              icon={r.intact ? ShieldCheck : CircleX}
              size={12}
              class={r.intact ? 'icon-ok' : 'icon-bad'}
            />
            {r.intact ? t('signatures.intact') : (r.error ?? t('signatures.notIntact'))}
          </li>
          <li class="item">
            <Icon
              icon={r.coversWholeDocument ? ShieldCheck : TriangleAlert}
              size={12}
              class={r.coversWholeDocument ? 'icon-ok' : 'icon-warn'}
            />
            {r.coversWholeDocument ? t('signatures.unchanged') : t('signatures.changedAfter')}
          </li>
          <li class="item">
            <Icon
              icon={r.certificateValid ? ShieldCheck : CircleAlert}
              size={12}
              class={r.certificateValid ? 'icon-ok' : 'icon-warn'}
            />
            {r.certificateValid ? t('signatures.certValid') : t('signatures.certExpired')}
          </li>
          <li class="item">
            <Icon
              icon={r.trusted ? ShieldCheck : CircleAlert}
              size={12}
              class={r.trusted ? 'icon-ok' : 'icon-warn'}
            />
            {r.selfSigned
              ? t('signatures.selfSigned')
              : t('signatures.issuedBy', { issuer: r.issuer })}
          </li>
          <li class={r.trusted ? 'valid' : 'warning'}>
            {t(r.trusted ? 'signatures.trustedChain' : 'signatures.untrustedChain')}
          </li>
          {#if r.chainError}<li class="chain-error">{r.chainError}</li>{/if}
          {#if r.timestamp}
            <li class={r.timestamp.trusted ? 'valid' : 'warning'}>
              {t(
                r.timestamp.trusted
                  ? 'signatures.trustedTimestamp'
                  : 'signatures.untrustedTimestamp',
              )}
              {#if r.timestamp.time}
                · {r.timestamp.time.toLocaleString(lang())}{/if}
              {#if r.timestamp.error}<div class="muted">{r.timestamp.error}</div>{/if}
            </li>
          {/if}
          <li>{t(`signatures.ltv.${r.ltv ?? 'absent'}`)}</li>
          {#if r.docMdp > 0}<li class="muted">
              {t(`signatures.docMdp.${r.docMdp}`)}
            </li>{/if}
        </ul>
      </div>
    {/each}
  </div>
{/if}

<style>
  .note {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .alert {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--danger);
  }

  .signatures {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    overflow: auto;
    padding: 0.5rem;
  }

  .card {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
    padding: 0.5rem;
    font-size: 12px;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-weight: 500;
  }

  .valid {
    color: var(--success);
  }

  .warning {
    color: var(--warning);
  }

  .invalid {
    color: var(--danger);
  }

  .certified {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    background-color: var(--accent-soft);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 11px;
    color: var(--accent-dark);
  }

  .signer {
    margin-top: 0.25rem;
    color: var(--text);
  }

  .muted {
    color: var(--text-muted);
  }

  .reason {
    color: var(--text-secondary);
  }

  .list {
    margin-top: 0.25rem;
    color: var(--text-secondary);
  }

  .list > li:not(:last-child) {
    margin-block-end: 0.125rem;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .item :global(.icon-ok) {
    color: var(--success);
  }

  .item :global(.icon-warn) {
    color: var(--color-amber-600);
  }

  .item :global(.icon-bad) {
    color: var(--danger);
  }

  .chain-error {
    overflow-wrap: break-word;
    color: var(--text-muted);
  }
</style>
