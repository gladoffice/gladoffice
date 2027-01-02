<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Proposal } from '@gladoffice/site-content/detect'
  import { untrack } from 'svelte'
  import { t } from './strings'

  /** What a website without .pages.yml holds, and which of it is used (docs/spec/site-content.md, 11) */
  let {
    proposal,
    onuse,
  }: {
    proposal: Proposal
    onuse: (chosen: { name: string; label: string }[]) => Promise<void>
  } = $props()

  const rows = $state(
    untrack(() => proposal.found).map(({ name, label, chosen }) => ({ name, label, chosen })),
  )
  const chosen = $derived(rows.filter((row) => row.chosen))
  let working = $state(false)

  async function use(event: SubmitEvent) {
    event.preventDefault()
    if (working || !chosen.length) return
    working = true
    await onuse(chosen.map(({ name, label }) => ({ name, label })))
    working = false
  }
</script>

<form class="found" novalidate onsubmit={use} data-content-found>
  <h1 tabindex="-1">{rows.length ? t('foundTitle') : t('foundNone')}</h1>
  {#if !rows.length}
    <p>{t('foundNoneNote')}</p>
  {:else}
    <ul>
      {#each proposal.found as { name, type, path, count, fields, left }, i (name)}
        <li data-content-found-item={path}>
          <div class="row">
            <input
              type="checkbox"
              bind:checked={rows[i]!.chosen}
              aria-label={rows[i]!.label}
              disabled={working}
            />
            <input
              type="text"
              bind:value={rows[i]!.label}
              aria-label={t('foundName')}
              disabled={working}
            />
            <span class="amount">
              {type === 'file' ? t('foundData') : t('foundCount', { count })}
            </span>
          </div>
          <details>
            <summary>{t('foundDetails')}</summary>
            <p>{t('foundFolder')} <code dir="ltr">{path}</code></p>
            <p class="fields" dir="ltr">
              {#each fields as field (field.name)}
                <code>{field.name}: {field.type}{field.list ? '[]' : ''}</code>
              {/each}
            </p>
            {#if left.length}
              <p>{t('foundLeft')} <code dir="ltr">{left.join(', ')}</code></p>
            {/if}
          </details>
        </li>
      {/each}
    </ul>
  {/if}
  {#if proposal.skipped.length}
    <p>{t('foundSkipped')}</p>
    <ul class="skipped">
      {#each proposal.skipped as { path, count, reason } (path + reason)}
        <li>
          <code dir="ltr">{path}</code>
          {t('foundCount', { count })}: {t(reason === 'format' ? 'foundFormat' : 'foundUnreadable')}
        </li>
      {/each}
    </ul>
  {/if}
  {#if rows.length}
    <p class="note">{t('foundNote')}</p>
    <button class="button primary" disabled={working || !chosen.length} data-content-use
      >{working ? t('saving') : t('foundUse')}</button
    >
  {/if}
</form>

<style>
  .found {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-6);
    width: 100%;
    margin-bottom: var(--space-6);
  }
  h1 {
    font-size: 32px;
  }
  p {
    margin: 0;
  }
  ul {
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: 14px 0;
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .row input[type='checkbox'] {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
  }
  .row input[type='text'] {
    flex: 1;
    min-width: 0;
  }
  .amount {
    flex: none;
    color: var(--text-secondary);
  }
  details {
    margin-top: var(--space-3);
    /* under the name, past the box */
    margin-inline-start: calc(16px + var(--space-4));
    color: var(--text-secondary);
    font-size: 13px;
  }
  summary {
    cursor: pointer;
  }
  details p {
    margin-top: var(--space-2);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-3);
  }
  code {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px), (pointer: coarse) {
    summary {
      padding-block: 12px;
    }
  }
</style>
