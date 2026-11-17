<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Key } from './i18n'
  import { SECTIONS, shownKeys, type KeyRow } from './keys'

  /**
   * The Keyboard shortcuts list (docs/spec/image-editor.md, Keyboard): every row of the
   * key table the editor's key handler reads, by section. Loaded when first opened.
   */
  let {
    rows,
    t,
    mac,
    onClose,
  }: {
    rows: readonly KeyRow[]
    t: (key: Key) => string
    /** shows ⌘ and ⌥ for Ctrl and Alt */
    mac: boolean
    onClose: () => void
  } = $props()

  const headingId = $props.id()
  const sections = $derived(
    SECTIONS.map((section) => ({ ...section, rows: rows.filter((row) => row.section === section.id) })).filter(
      (section) => section.rows.length,
    ),
  )
  const label = (row: KeyRow) => (typeof row.label === 'string' ? t(row.label) : row.label.map(t).join(', '))

  let panel = $state<HTMLDivElement>()
  $effect(() => panel?.focus({ preventScroll: true }))
</script>

<div class="pe-sc-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose()}>
  <div bind:this={panel} class="pe-sc" role="dialog" aria-modal="true" aria-labelledby={headingId} tabindex="-1" data-pe-shortcuts-list>
    <div class="pe-sc-head">
      <h2 id={headingId}>{t('shortcuts')}</h2>
      <button type="button" onclick={onClose}>{t('close')}</button>
    </div>
    <div class="pe-sc-grid">
      {#each sections as section (section.id)}
        <section>
          <h3>{t(section.name)}</h3>
          <dl>
            {#each section.rows as row (row.id)}
              <div class="pe-sc-row" data-pe-key-row={row.id}>
                <dt>{label(row)}</dt>
                <dd>
                  {#if row.showText}<kbd>{t(row.showText)}</kbd>{:else}
                    {#each shownKeys(row, mac) as keys, i (i)}<kbd>{keys}</kbd>{/each}
                  {/if}
                </dd>
              </div>
            {/each}
          </dl>
        </section>
      {/each}
    </div>
  </div>
</div>

<style>
  .pe-sc-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--color-bg-overlay);
  }
  .pe-sc {
    width: min(720px, 100%);
    max-height: 100%;
    overflow: auto;
    padding: 16px 20px 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-modal-strong);
    outline: none;
    font-size: 12px;
  }
  .pe-sc-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }
  button {
    cursor: pointer;
    font: inherit;
    color: inherit;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
    background: none;
  }
  button:hover {
    background: var(--bg-hover);
  }
  .pe-sc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 16px 32px;
  }
  h3 {
    margin: 0 0 6px;
    font-size: 11px;
    font-weight: 700;
    color: var(--color-text-secondary);
  }
  dl {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
  }
  /* a long name wraps in its own column; the keys stay beside its first line */
  .pe-sc-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 2px 12px;
  }
  dt {
    flex: 1;
    min-width: 0;
  }
  dd {
    flex: none;
    max-width: 60%;
    justify-content: flex-end;
  }
  dd {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0 0 0 auto;
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-4, 4px);
    background: var(--surface-subtle);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
</style>
