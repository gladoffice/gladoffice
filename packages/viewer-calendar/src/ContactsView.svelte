<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { text, uiLang, type Strings } from './i18n'
  import type { Contact, Typed } from './vcard'

  /**
   * The contacts of a vcf file (docs/spec/viewers.md, Calendar and contacts): a list and the
   * chosen contact's details. A photo shows only when the card holds it.
   */
  let { contacts, lang, strings }: { contacts: Contact[]; lang: string; strings: Strings } =
    $props()

  const t = (key: keyof Strings) => text(strings, uiLang(lang), key)
  let chosen = $state(0)
  const contact = $derived(contacts[chosen])
  const lists = $derived(
    contact
      ? ([
          ['phones', contact.phones],
          ['emails', contact.emails],
          ['addresses', contact.addresses],
        ] as [keyof Strings, Typed[]][])
      : [],
  )
</script>

<div class="vcc-contacts">
  <ul class="vcc-list" aria-label={t('contacts')}>
    {#if !contacts.length}
      <li class="vcc-empty">{t('noContacts')}</li>
    {/if}
    {#each contacts as item, i (i)}
      <li>
        <button
          type="button"
          aria-pressed={i === chosen}
          onclick={() => (chosen = i)}
          data-contact-item
        >
          <span class="vcc-name">{item.name}</span>
          {#if item.org}<span class="vcc-org">{item.org}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if contact}
    <section class="vcc-details" aria-label={t('details')} data-contact-details>
      <div class="vcc-head">
        {#if contact.photo}<img class="vcc-photo" src={contact.photo} alt="" />{/if}
        <div>
          <h2>{contact.name}</h2>
          {#if contact.title || contact.org}
            <p class="vcc-sub">{[contact.title, contact.org].filter(Boolean).join(' · ')}</p>
          {/if}
        </div>
      </div>
      <dl>
        {#each lists as [key, values] (key)}
          {#if values.length}
            <dt>{t(key)}</dt>
            {#each values as value, i (i)}
              <dd>
                {value.value}
                {#if value.types.length}<span class="vcc-type">{value.types.join(', ')}</span>{/if}
              </dd>
            {/each}
          {/if}
        {/each}
        {#if contact.urls.length}
          <dt>{t('website')}</dt>
          {#each contact.urls as url, i (i)}
            <dd>
              {#if /^https?:\/\//i.test(url)}
                <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>
              {:else}{url}{/if}
            </dd>
          {/each}
        {/if}
        {#if contact.birthday}
          <dt>{t('birthday')}</dt>
          <dd>{contact.birthday}</dd>
        {/if}
        {#if contact.note}
          <dt>{t('note')}</dt>
          <dd class="vcc-text">{contact.note}</dd>
        {/if}
      </dl>
    </section>
  {/if}
</div>

<style>
  .vcc-contacts {
    display: flex;
    flex-wrap: wrap;
    height: 100%;
    color: var(--text);
  }
  .vcc-list {
    flex: 1 1 220px;
    max-width: 100%;
    margin: 0;
    padding: var(--space-2);
    list-style: none;
    overflow: auto;
    border-right: 1px solid var(--border);
  }
  .vcc-empty {
    color: var(--text-muted);
    padding: var(--space-2);
  }
  .vcc-list button {
    cursor: pointer;
    display: flex;
    flex-direction: column;
    width: 100%;
    text-align: start;
    padding: var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
  }
  .vcc-list button:hover {
    background: var(--bg-hover);
  }
  .vcc-list button[aria-pressed='true'] {
    background: var(--active-bg);
  }
  .vcc-name,
  .vcc-org {
    overflow-wrap: anywhere;
  }
  .vcc-org,
  .vcc-sub,
  .vcc-type,
  dt {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .vcc-details {
    flex: 3 1 300px;
    min-width: 0;
    overflow: auto;
    padding: var(--space-4);
  }
  .vcc-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .vcc-photo {
    width: 72px;
    height: 72px;
    object-fit: cover;
    border-radius: 50%;
  }
  h2 {
    margin: 0;
    font-size: var(--text-lg);
    overflow-wrap: anywhere;
  }
  .vcc-sub {
    margin: var(--space-1) 0 0;
  }
  dl {
    margin: var(--space-3) 0 0;
  }
  dt {
    margin-top: var(--space-2);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .vcc-type {
    margin-inline-start: var(--space-2);
  }
  .vcc-text {
    white-space: pre-wrap;
  }
</style>
