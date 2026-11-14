<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { BadgeCheck, CircleAlert, CircleX, ShieldCheck, TriangleAlert } from 'lucide';
  import { documentStore } from '@/app/stores/documentStore';
  import { protectActions } from '@/app/protect/protectActions';
  import { trustStore } from '@/app/protect/trustStore';
  import type { SignatureReport } from '@/engine/sign';
  import Icon from '@/web-svelte/Icon.svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
  const trust = watch(trustStore);
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const trusted = $derived(trust.current.certificates);
  let cache = $state.raw<{
    doc: typeof doc;
    revision: number;
    trusted: typeof trusted;
    reports: SignatureReport[];
    error?: string;
  } | null>(null);
  $effect(() => {
    const source = doc,
      version = revision,
      certificates = trusted;
    let cancelled = false;
    if (source)
      void protectActions
        .verifyDetailed()
        .then((reports) => {
          if (!cancelled)
            cache = { doc: source, revision: version, trusted: certificates, reports };
        })
        .catch((e: unknown) => {
          if (!cancelled)
            cache = {
              doc: source,
              revision: version,
              trusted: certificates,
              reports: [],
              error: e instanceof Error ? e.message : String(e),
            };
        });
    return () => {
      cancelled = true;
    };
  });
  const ready = $derived(
    cache?.doc === doc && cache.revision === revision && cache.trusted === trusted,
  );
  const reports = $derived(ready ? cache!.reports : []);
  const statusOf = (r: SignatureReport) =>
    !r.intact ? 'invalid' : !r.coversWholeDocument ? 'modified' : r.trusted ? 'valid' : 'untrusted';
</script>

{#if !doc}<div class="box">{t('panels.empty')}</div>
{:else if !ready}<div class="box">{t('signatures.verifying')}</div>
{:else if cache?.error}<div role="alert" class="alert">{cache.error}</div>
{:else if reports.length === 0}<div class="box">
    {t('signatures.none')}
  </div>
{:else}
  <div class="signatures-panel" data-testid="signatures-panel">
    {#each reports as r (r.index)}
      {@const status = statusOf(r)}
      {@const warning = status === 'modified' || status === 'untrusted'}
      <div class="signatures-panel-box" data-testid={`signature-${r.index}`} data-status={status}>
        <div class={['row', status === 'valid' ? 'valid' : warning ? 'warning' : 'not-warning']}>
          <Icon
            icon={status === 'valid' ? ShieldCheck : warning ? TriangleAlert : CircleX}
            size={15}
          />
          <span>{t(`signatures.status.${status}`)}</span>
          {#if r.docMdp > 0}
            <span class="text"
              ><Icon icon={BadgeCheck} size={12} /> {t('signatures.certified')}</span
            >
          {/if}
        </div>
        <div class="signatures-panel-box-box">{r.signer || t('signatures.unknownSigner')}</div>
        {#if r.signingTime}<div class="box-2">
            {r.signingTime.toLocaleString(lang())}
          </div>{/if}
        {#if r.reason}<div class="box-3">
            {t('signatures.reason', { reason: r.reason })}
          </div>{/if}
        <ul class="list">
          <li class="item">
            <Icon
              icon={r.intact ? ShieldCheck : CircleX}
              size={12}
              class={r.intact ? 'text-green-600' : 'text-red-600'}
            />
            {r.intact ? t('signatures.intact') : (r.error ?? t('signatures.notIntact'))}
          </li>
          <li class="item">
            <Icon
              icon={r.coversWholeDocument ? ShieldCheck : TriangleAlert}
              size={12}
              class={r.coversWholeDocument ? 'text-green-600' : 'text-amber-600'}
            />
            {r.coversWholeDocument ? t('signatures.unchanged') : t('signatures.changedAfter')}
          </li>
          <li class="item">
            <Icon
              icon={r.certificateValid ? ShieldCheck : CircleAlert}
              size={12}
              class={r.certificateValid ? 'text-green-600' : 'text-amber-600'}
            />
            {r.certificateValid ? t('signatures.certValid') : t('signatures.certExpired')}
          </li>
          <li class="item">
            <Icon
              icon={r.trusted ? ShieldCheck : CircleAlert}
              size={12}
              class={r.trusted ? 'text-green-600' : 'text-amber-600'}
            />
            {r.selfSigned
              ? t('signatures.selfSigned')
              : t('signatures.issuedBy', { issuer: r.issuer })}
          </li>
          <li class={r.trusted ? 'valid' : 'warning'}>
            {t(r.trusted ? 'signatures.trustedChain' : 'signatures.untrustedChain')}
          </li>
          {#if r.chainError}<li class="list-item">{r.chainError}</li>{/if}
          {#if r.timestamp}
            <li class={r.timestamp.trusted ? 'valid' : 'warning'}>
              {t(
                r.timestamp.trusted
                  ? 'signatures.trustedTimestamp'
                  : 'signatures.untrustedTimestamp',
              )}
              {#if r.timestamp.time}
                · {r.timestamp.time.toLocaleString(lang())}{/if}
              {#if r.timestamp.error}<div class="box-2">{r.timestamp.error}</div>{/if}
            </li>
          {/if}
          <li>{t(`signatures.ltv.${r.ltv ?? 'absent'}`)}</li>
          {#if r.docMdp > 0}<li class="box-2">
              {t(`signatures.docMdp.${r.docMdp}`)}
            </li>{/if}
        </ul>
      </div>
    {/each}
  </div>
{/if}

<style>
  .box {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .alert {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--danger);
  }

  .signatures-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    overflow: auto;
    padding: 0.5rem;
  }

  .signatures-panel-box {
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
    padding: 0.5rem;
    font-size: 12px;
  }

  .row {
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

  .not-warning {
    color: var(--danger);
  }

  .text {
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

  .signatures-panel-box-box {
    margin-top: 0.25rem;
    color: var(--text);
  }

  .box-2 {
    color: var(--text-muted);
  }

  .box-3 {
    color: var(--text-secondary);
  }

  .list {
    margin-top: 0.25rem;
    color: var(--text-secondary);
  }

  :where(.list > :global(:not(:last-child))) {
    margin-block-start: 0;
    margin-block-end: 0.125rem;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .list-item {
    overflow-wrap: break-word;
    color: var(--text-muted);
  }

  .row.valid.warning {
    color: var(--success);
  }
</style>
