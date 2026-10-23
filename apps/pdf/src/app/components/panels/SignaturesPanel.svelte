<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { BadgeCheck, CircleAlert, CircleX, ShieldCheck, TriangleAlert } from 'lucide';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { protectActions } from '@/app/protect/protectActions';
  import { useTrustStore } from '@/app/protect/trustStore';
  import type { SignatureReport } from '@/engine/sign';
  import Icon from '@/web-svelte/Icon.svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';

  const document = watch(useDocumentStore);
  const trust = watch(useTrustStore);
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

{#if !doc}<div class="p-3 text-[12px] text-slate-500">{t('panels.empty')}</div>
{:else if !ready}<div class="p-3 text-[12px] text-slate-500">{t('signatures.verifying')}</div>
{:else if cache?.error}<div role="alert" class="p-3 text-[12px] text-red-700">{cache.error}</div>
{:else if reports.length === 0}<div class="p-3 text-[12px] text-slate-500">
    {t('signatures.none')}
  </div>
{:else}
  <div class="flex flex-col gap-2 overflow-auto p-2" data-testid="signatures-panel">
    {#each reports as r (r.index)}
      {@const status = statusOf(r)}
      {@const warning = status === 'modified' || status === 'untrusted'}
      <div
        class="rounded border border-slate-200 bg-white p-2 text-[12px]"
        data-testid={`signature-${r.index}`}
        data-status={status}
      >
        <div
          class={[
            'flex items-center gap-1.5 font-medium',
            status === 'valid' ? 'text-green-700' : warning ? 'text-amber-700' : 'text-red-700',
          ]}
        >
          <Icon
            icon={status === 'valid' ? ShieldCheck : warning ? TriangleAlert : CircleX}
            size={15}
          />
          <span>{t(`signatures.status.${status}`)}</span>
          {#if r.docMdp > 0}
            <span
              class="ml-auto flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-800"
              ><Icon icon={BadgeCheck} size={12} /> {t('signatures.certified')}</span
            >
          {/if}
        </div>
        <div class="mt-1 text-slate-800">{r.signer || t('signatures.unknownSigner')}</div>
        {#if r.signingTime}<div class="text-slate-500">
            {r.signingTime.toLocaleString(lang())}
          </div>{/if}
        {#if r.reason}<div class="text-slate-600">
            {t('signatures.reason', { reason: r.reason })}
          </div>{/if}
        <ul class="mt-1 space-y-0.5 text-slate-600">
          <li class="flex items-center gap-1">
            <Icon
              icon={r.intact ? ShieldCheck : CircleX}
              size={12}
              class={r.intact ? 'text-green-600' : 'text-red-600'}
            />
            {r.intact ? t('signatures.intact') : (r.error ?? t('signatures.notIntact'))}
          </li>
          <li class="flex items-center gap-1">
            <Icon
              icon={r.coversWholeDocument ? ShieldCheck : TriangleAlert}
              size={12}
              class={r.coversWholeDocument ? 'text-green-600' : 'text-amber-600'}
            />
            {r.coversWholeDocument ? t('signatures.unchanged') : t('signatures.changedAfter')}
          </li>
          <li class="flex items-center gap-1">
            <Icon
              icon={r.certificateValid ? ShieldCheck : CircleAlert}
              size={12}
              class={r.certificateValid ? 'text-green-600' : 'text-amber-600'}
            />
            {r.certificateValid ? t('signatures.certValid') : t('signatures.certExpired')}
          </li>
          <li class="flex items-center gap-1">
            <Icon
              icon={r.trusted ? ShieldCheck : CircleAlert}
              size={12}
              class={r.trusted ? 'text-green-600' : 'text-amber-600'}
            />
            {r.selfSigned
              ? t('signatures.selfSigned')
              : t('signatures.issuedBy', { issuer: r.issuer })}
          </li>
          <li class={r.trusted ? 'text-green-700' : 'text-amber-700'}>
            {t(r.trusted ? 'signatures.trustedChain' : 'signatures.untrustedChain')}
          </li>
          {#if r.chainError}<li class="break-words text-slate-500">{r.chainError}</li>{/if}
          {#if r.timestamp}
            <li class={r.timestamp.trusted ? 'text-green-700' : 'text-amber-700'}>
              {t(
                r.timestamp.trusted
                  ? 'signatures.trustedTimestamp'
                  : 'signatures.untrustedTimestamp',
              )}
              {#if r.timestamp.time}
                · {r.timestamp.time.toLocaleString(lang())}{/if}
              {#if r.timestamp.error}<div class="text-slate-500">{r.timestamp.error}</div>{/if}
            </li>
          {/if}
          <li>{t(`signatures.ltv.${r.ltv ?? 'absent'}`)}</li>
          {#if r.docMdp > 0}<li class="text-slate-500">
              {t(`signatures.docMdp.${r.docMdp}`)}
            </li>{/if}
        </ul>
      </div>
    {/each}
  </div>
{/if}
