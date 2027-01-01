<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { downloadFile } from '@gladoffice/platform/browser'
  import {
    contactText,
    fitsQr,
    qrLevels,
    qrShape,
    qrSvg,
    wifiText,
    type Contact,
    type QrLevel,
    type Wifi,
  } from '@gladoffice/tools-core/qr'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { notify } from '../../lib/notices.svelte'
  import { kept } from '../kept.svelte'
  import { pngOf } from './picture'
  import { t } from './strings'

  const kinds = ['text', 'wifi', 'contact'] as const
  const securities = ['WPA', 'WEP', 'nopass'] as const
  const contactFields: [keyof Contact, HTMLInputAttributes][] = [
    ['firstName', { type: 'text' }],
    ['lastName', { type: 'text' }],
    ['phone', { type: 'tel' }],
    ['email', { type: 'email' }],
    ['organization', { type: 'text' }],
    ['website', { type: 'url' }],
  ]

  interface Own {
    kind: (typeof kinds)[number]
    text: string
    wifi: Wifi
    contact: Contact
    level: QrLevel
  }
  const own = kept<Own>('qr', {
    kind: 'text',
    text: '',
    wifi: { name: '', password: '', security: 'WPA', hidden: false },
    contact: { firstName: '', lastName: '', phone: '', email: '', organization: '', website: '' },
    level: 'M',
  })
  const { wifi, contact } = own
  const kind = $derived(own.kind)
  const level = $derived(own.level)

  /** the text of the code; empty while something it needs is missing */
  const contents = $derived.by(() => {
    if (kind === 'text') return own.text.trim()
    if (kind === 'contact')
      return Object.values(contact).some((value) => value.trim())
        ? // a phone's keyboard puts a space after what it completes
          contactText({
            firstName: contact.firstName.trim(),
            lastName: contact.lastName.trim(),
            phone: contact.phone.trim(),
            email: contact.email.trim(),
            organization: contact.organization.trim(),
            website: contact.website.trim(),
          })
        : ''
    return wifi.name && (wifi.password || wifi.security === 'nopass') ? wifiText(wifi) : ''
  })
  const fits = $derived(fitsQr(contents, level))
  const shape = $derived(contents && fits ? qrShape(contents, level) : undefined)

  const save = (file: 'png' | 'svg', mimeType: string, bytes: Uint8Array) =>
    downloadFile({ name: `qr-code.${file}`, mimeType, bytes })
  const saveSvg = () =>
    save('svg', 'image/svg+xml', new TextEncoder().encode(qrSvg(contents, { level })))
  const savePng = async () =>
    save('png', 'image/png', new Uint8Array(await (await pngOf(shape!)).arrayBuffer()))

  async function copy() {
    try {
      // the promise goes in at once: Safari copies only right after a press
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(shape!) })])
      notify(() => t('pictureCopied'))
    } catch (error) {
      notify(() => t('pictureNotCopied'), error)
    }
  }
</script>

<div class="kinds" role="radiogroup" aria-label={t('contents')}>
  {#each kinds as id (id)}
    <label><input type="radio" value={id} bind:group={own.kind} />{t(`kind_${id}`)}</label>
  {/each}
</div>
<div class="make">
  <div class="tool-stack">
    {#if kind === 'text'}
      <div class="tool-field">
        <label for="qr-text">{t('text')}</label>
        <textarea id="qr-text" rows="5" dir="auto" spellcheck="false" bind:value={own.text}
        ></textarea>
      </div>
    {:else if kind === 'wifi'}
      <div class="fields long">
        <div class="tool-field">
          <label for="qr-wifi-name">{t('name')}</label>
          <input
            id="qr-wifi-name"
            type="text"
            dir="auto"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            bind:value={wifi.name}
          />
        </div>
        <div class="tool-field">
          <label for="qr-wifi-security">{t('security')}</label>
          <Select
            id="qr-wifi-security"
            bind:value={wifi.security}
            options={securities.map((value) => ({ value, label: t(`security_${value}`) }))}
          />
        </div>
        {#if wifi.security !== 'nopass'}
          <div class="tool-field">
            <label for="qr-wifi-password">{t('password')}</label>
            <!-- shown as typed: the code tells it to everybody who scans it -->
            <input
              id="qr-wifi-password"
              type="text"
              dir="auto"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              bind:value={wifi.password}
            />
          </div>
        {/if}
      </div>
      <label class="check"><input type="checkbox" bind:checked={wifi.hidden} />{t('hidden')}</label>
    {:else}
      <div class="fields">
        {#each contactFields as [field, attributes] (field)}
          <div class="tool-field">
            <label for="qr-{field}">{t(field)}</label>
            <input
              id="qr-{field}"
              dir="auto"
              autocomplete="off"
              {...attributes}
              bind:value={contact[field]}
            />
          </div>
        {/each}
      </div>
    {/if}

    <div class="tool-field">
      <label for="qr-level">{t('level')}</label>
      <Select
        id="qr-level"
        aria-describedby="qr-level-note"
        bind:value={own.level}
        options={qrLevels.map((value) => ({ value, label: t(`level_${value}`) }))}
      />
      <p id="qr-level-note" class="tool-note">{t('levelNote')}</p>
    </div>
  </div>

  <div class="result">
    {#if shape}
      <svg
        class="code"
        role="img"
        aria-label={t('code')}
        viewBox="0 0 {shape.size} {shape.size}"
        shape-rendering="crispEdges"
        data-qr-code
      >
        <!-- black on white in the dark theme too: a reader needs the contrast -->
        <rect width={shape.size} height={shape.size} fill="white" />
        <path d={shape.path} fill="black" />
      </svg>
    {:else}
      <div class="code empty">
        {#if fits}<p class="tool-note">{t('codeHere')}</p>
        {:else}<p class="tool-failure" role="alert">{t('tooLong')}</p>{/if}
      </div>
    {/if}
    <div class="actions">
      <button type="button" class="tool-button primary" disabled={!shape} onclick={savePng}
        >{t('savePng')}</button
      >
      <button type="button" class="tool-button" disabled={!shape} onclick={saveSvg}
        >{t('saveSvg')}</button
      >
      <button type="button" class="tool-button wide" disabled={!shape} onclick={copy}
        >{t('copyPicture')}</button
      >
    </div>
  </div>
</div>

<style>
  .make {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 272px;
    gap: 40px;
    align-items: start;
  }
  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-5);
    margin-bottom: var(--space-5);
  }
  .kinds label,
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 32px;
    cursor: pointer;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--space-5);
  }
  .long {
    grid-template-columns: minmax(0, 1fr);
  }
  textarea {
    width: 100%;
    resize: vertical;
  }
  .result {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .code {
    display: block;
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 1;
    border: 1px solid var(--border);
    border-radius: var(--radius-12);
  }
  .empty {
    display: grid;
    padding: var(--space-6);
    place-items: center;
    border-style: dashed;
    border-color: var(--border-strong);
    text-align: center;
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }
  .wide {
    grid-column: 1 / -1;
  }
  @media (max-width: 680px) {
    .make {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-6);
    }
    .result {
      width: 100%;
      max-width: 320px;
      margin: 0 auto;
    }
  }
  @media (max-width: 600px), (pointer: coarse) {
    .kinds label,
    .check {
      min-height: 44px;
    }
  }
</style>
