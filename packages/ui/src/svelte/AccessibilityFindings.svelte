<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import type { AccessibilityText } from './accessibility-strings.svelte'

  /** a finding in the panel of any editor (docs/spec/document-accessibility.md) */
  export interface AccessibilityRow {
    rule: AccessibilityText
    /** unique within its rule; what is typed for a picture stays with it */
    key: string
    /** what the button to its place says */
    place?: string
    show?(): void
    /** present where alternative text is what is missing */
    setAlt?(value: { text: string } | { decorative: true }): void
    fix?: { label: string; run(): void }
  }
</script>

<script lang="ts">
  import { accessibilityText } from './accessibility-strings.svelte'

  let {
    rows,
    rules,
    canEdit,
    lang,
  }: {
    /** null: not checked yet */
    rows: readonly AccessibilityRow[] | null
    /** the order the rules are listed in */
    rules: readonly AccessibilityText[]
    canEdit: boolean
    lang: string
  } = $props()

  const groups = $derived(
    rules
      .map((rule) => ({ rule, list: (rows ?? []).filter((row) => row.rule === rule) }))
      .filter(({ list }) => list.length),
  )
</script>

<div aria-live="polite">
  {#if rows && !rows.length}<p>{accessibilityText(lang, 'none')}</p>{/if}
  {#each groups as { rule, list } (rule)}
    <section data-rule={rule}>
      <h3>{accessibilityText(lang, rule)} ({list.length})</h3>
      <ul>
        {#each list as row (row.key)}
          <li>
            {#if row.show}
              <button type="button" class="accessibility-place" onclick={row.show}
                >{row.place}</button
              >
            {/if}
            {#if row.setAlt}
              <form
                onsubmit={(event) => {
                  event.preventDefault()
                  const text = new FormData(event.currentTarget).get('text')
                  if (typeof text === 'string' && text.trim()) row.setAlt?.({ text })
                }}
              >
                <input
                  name="text"
                  maxlength="2000"
                  placeholder={accessibilityText(lang, 'altText')}
                  aria-label={accessibilityText(lang, 'altText')}
                  disabled={!canEdit}
                />
                <button class="accessibility-fix" disabled={!canEdit}
                  >{accessibilityText(lang, 'save')}</button
                >
                <button
                  class="accessibility-fix"
                  type="button"
                  disabled={!canEdit}
                  onclick={() => row.setAlt?.({ decorative: true })}
                  >{accessibilityText(lang, 'decorative')}</button
                >
              </form>
            {:else if row.fix}
              <button
                type="button"
                class="accessibility-fix"
                disabled={!canEdit}
                onclick={row.fix.run}>{row.fix.label}</button
              >
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</div>

<style>
  p {
    margin: 0;
    padding: 12px 14px;
    font-size: 12px;
    color: var(--text-dim);
  }

  h3 {
    margin: 4px 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    margin: 4px 0;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 12px;
  }
  button {
    cursor: pointer;
    font: inherit;
    color: var(--text);
  }
  .accessibility-place {
    display: block;
    width: 100%;
    overflow: hidden;
    border: none;
    background: none;
    padding: 2px 0;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .accessibility-place:hover {
    text-decoration: underline;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  input {
    flex: 1 1 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .accessibility-fix {
    max-width: 100%;
    padding: 3px 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    text-align: start;
  }
  .accessibility-fix:hover:not(:disabled) {
    background: var(--hover);
  }
</style>
