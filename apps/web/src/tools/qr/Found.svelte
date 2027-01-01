<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { readQrText, webAddress } from '@gladoffice/tools-core/qr'
  import CopyButton from '../CopyButton.svelte'
  import { t, type QrKey } from './strings'

  /** What a code says (docs/spec/tools.md, QR code): nothing in it is opened or joined by itself */
  let { text }: { text: string } = $props()

  const found = $derived(readQrText(text))
  const rows = $derived.by((): { label: QrKey; value: string; copy?: boolean }[] => {
    if (found.kind === 'contact')
      return found.fields.map(({ field, value }) => ({
        label: `field_${field}`,
        value,
        copy: true,
      }))
    if (found.kind !== 'wifi') return []
    return [
      { label: 'name', value: found.name, copy: true },
      ...(found.password
        ? [{ label: 'password' as const, value: found.password, copy: true }]
        : []),
      { label: 'security', value: t(`security_${found.security}`) },
    ]
  })
</script>

{#snippet link(url: string)}
  <a href={url} target="_blank" rel="noopener noreferrer" dir="ltr">{url}</a>
{/snippet}

<article class="tool-panel" data-qr-found={found.kind}>
  {#if found.kind === 'link'}
    <div class="line">
      <p class="tool-result host"><bdi dir="ltr">{found.host}</bdi></p>
      <CopyButton text={found.url} />
    </div>
    <p class="address">{@render link(found.url)}</p>
  {:else if found.kind === 'text'}
    <div class="line">
      <p class={['text', text.length <= 40 && 'tool-result']} dir="auto">{text}</p>
      <CopyButton {text} />
    </div>
  {:else}
    <h2>{t(found.kind === 'wifi' ? 'foundWifi' : 'foundContact')}</h2>
    <dl>
      {#each rows as { label, value, copy }, k (k)}
        {@const address = label === 'field_website' ? webAddress(value) : undefined}
        <div>
          <dt class="tool-note">{t(label)}</dt>
          <dd class="line">
            <div>
              {#if address}{@render link(address.url)}{:else}<bdi class="value">{value}</bdi>{/if}
            </div>
            {#if copy}<CopyButton text={value} label={t('copyField', { field: t(label) })} />{/if}
          </dd>
        </div>
      {/each}
    </dl>
    {#if found.kind === 'wifi' && found.hidden}<p class="tool-note">{t('hidden')}</p>{/if}
  {/if}
</article>

<style>
  a {
    color: var(--accent);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .line > :first-child {
    flex: 1;
    min-width: 0;
  }
  .host {
    font-size: clamp(24px, 6vw, 36px);
  }
  .address {
    margin: var(--space-3) 0 0;
    overflow-wrap: anywhere;
  }
  .text {
    margin: 0;
    font-size: 20px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .text.tool-result {
    font-size: clamp(28px, 7vw, 40px);
  }
  dl {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: var(--space-5) 0 0;
  }
  dd {
    margin: 0;
    font-size: 20px;
    overflow-wrap: anywhere;
  }
  .value {
    white-space: pre-wrap;
  }
  dl + p {
    margin-top: var(--space-4);
  }
</style>
