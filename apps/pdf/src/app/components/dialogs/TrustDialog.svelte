<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch, lang } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { UserFacingError, errorMessage } from '@/app/error-message';
  import { getPlatform } from '@/platform';
  import {
    inspectCertificates,
    useTrustStore,
    type TrustedCertificate,
  } from '@/app/protect/trustStore';
  let { onClose }: { onClose: () => void } = $props();
  const trust = watch(useTrustStore);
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
    <div class="font-medium">{c.name}</div>
    <div class="text-slate-500">
      {t('signatures.expires', { date: new Date(c.expires).toLocaleDateString(lang()) })}
    </div>
    <div class="break-all font-mono text-[10px]">
      SHA-256: {c.fingerprint.match(/../g)?.join(':')}
    </div>
  </div>
{/snippet}

<Modal title={t('signatures.trustStore')} width="md" testId="trust-dialog" {onClose}>
  <p class="mb-3 text-[12px] text-slate-600">{t('signatures.trustHelp')}</p>
  <div class="max-h-[340px] space-y-2 overflow-auto text-[12px]">
    {#each certificates as c (c.fingerprint)}
      <div class="flex items-start gap-2 rounded border p-2">
        <div class="min-w-0 flex-1">{@render entry(c)}</div>
        <Button onclick={() => useTrustStore.getState().remove(c.fingerprint)}>
          {t('common.remove')}
        </Button>
      </div>
    {/each}
    {#each pending as c (c.fingerprint)}
      <div class="rounded border border-blue-300 bg-blue-50 p-2">{@render entry(c)}</div>
    {/each}
  </div>
  {#if error}
    <p role="alert" class="mt-2 text-[12px] text-red-700">{error}</p>
  {/if}
  <div class="mt-4 flex flex-wrap justify-end gap-2">
    <Button onclick={pick}>{t('signatures.importCertificates')}</Button>
    {#if !!pending.length}
      <Button
        variant="primary"
        onclick={() => {
          try {
            useTrustStore.getState().add(pending);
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
