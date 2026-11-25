<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The font embedding row and list (docs/spec/font-embedding.md, 2 and 3), shared by the
     shell's Save As, File › Document properties and the SVG export. The "Embed fonts" switch;
     when on, every family the document uses with its status, a checkbox where it can be
     embedded, `*` after device fonts with one footnote, and "Only the characters used".
     Carries no translations: its English strings (FONT_EMBED_STRINGS) go through `t`.
     Styled with the @gladoffice/ui tokens, which the host page loads. -->
<script lang="ts">
  import { format, type Params } from '@gladoffice/i18n'
  import type {
    EmbedFontRow,
    EmbedStatus,
    FontEmbedSetting,
    FontEmbedState,
  } from '@gladoffice/platform/font-embed'
  import { listAllDeviceFonts } from './device'
  import { EMBED_STATUS_TEXT } from './embed-strings'

  let {
    embedding,
    onChange,
    t = format,
    switchRow = true,
    subsetOption = true,
  }: {
    /** the editor's rows and stored setting; undefined while they are read */
    embedding: FontEmbedState | undefined
    /** every change, as the whole setting */
    onChange: (setting: FontEmbedSetting) => void
    /** translates the list's English strings (FONT_EMBED_STRINGS) */
    t?: (source: string, params?: Params) => string
    /** false: no switch, the list always shows (the SVG export's Embed fonts choice) */
    switchRow?: boolean
    /** false: no "Only the characters used" */
    subsetOption?: boolean
  } = $props()

  const propsId = $props.id()
  const uid = `font-embed-${propsId}`

  /** the setting as the user changes it; starts from the editor's */
  let edited = $state<FontEmbedSetting | undefined>()
  /** statuses found after the user granted font access, by family */
  let granted = $state<Record<string, EmbedStatus>>({})

  const setting = $derived(edited ?? embedding?.setting)
  const rows = $derived(
    (embedding?.rows ?? []).map((row): EmbedFontRow => {
      const status = granted[row.family]
      if (!status || status === row.status) return row
      const device = status === 'device'
      return { ...row, status, selectable: device, star: device, checked: false }
    }),
  )
  const checked = $derived.by(() => {
    const families = setting?.families
    return new Set(families ? families : rows.filter((row) => row.checked).map((row) => row.family))
  })
  const open = $derived(!switchRow || !!setting?.embed)
  const starred = $derived(rows.some((row) => row.star))

  function change(next: Partial<FontEmbedSetting>): void {
    if (!setting) return
    edited = { ...setting, ...next }
    onChange($state.snapshot(edited))
  }

  function toggle(row: EmbedFontRow, on: boolean): void {
    // any checkbox stores the explicit list, in the rows' order
    const families = rows
      .filter((other) => other.selectable && (other === row ? on : checked.has(other.family)))
      .map((other) => other.family)
    change({ families })
  }

  // the permission prompt needs this click: the enumeration starts before any await
  function allowAccess(): void {
    const enumeration = listAllDeviceFonts()
    void enumeration.then(async (fonts) => {
      if (!fonts) return
      const { familyStatus } = await import('./embed')
      const waiting = rows.filter((row) => row.status === 'no-access')
      const found = await Promise.all(
        waiting.map((row) => familyStatus(row.family).catch(() => row.status)),
      )
      const next = { ...granted }
      waiting.forEach((row, i) => (next[row.family] = found[i]!))
      granted = next
    })
  }
</script>

<div class="font-embed-list" data-embed={setting?.embed ? 'on' : 'off'}>
  {#if switchRow}
    <label class="font-embed-switch">
      <input
        type="checkbox"
        role="switch"
        checked={!!setting?.embed}
        disabled={!setting}
        onchange={(event) => change({ embed: event.currentTarget.checked })}
      />
      <span>{t('Embed fonts')}</span>
    </label>
  {/if}
  {#if open}
    {#if !embedding}
      <p class="font-embed-note" role="status">{t('Reading the fonts…')}</p>
    {:else if rows.length === 0}
      <p class="font-embed-note">{t('This document uses no fonts that can be listed.')}</p>
    {:else}
      <ul class="font-embed-rows" aria-label={t('Fonts to embed')}>
        {#each rows as row, i (row.family)}
          {@const id = `${uid}-${i}`}
          <li
            class="font-embed-row"
            class:greyed={!row.selectable}
            data-family={row.family}
            data-status={row.status}
          >
            <input
              {id}
              type="checkbox"
              checked={row.selectable && checked.has(row.family)}
              disabled={!row.selectable}
              aria-describedby="{id}-status"
              onchange={(event) => toggle(row, event.currentTarget.checked)}
            />
            <label for={id} class="font-embed-name"
              >{row.family}{#if row.star}<span class="font-embed-star" aria-hidden="true">*</span
                >{/if}</label
            >
            {#if row.status === 'no-access'}
              <button type="button" id="{id}-status" class="font-embed-access" onclick={allowAccess}
                >{t(EMBED_STATUS_TEXT[row.status])}</button
              >
            {:else}
              <span id="{id}-status" class="font-embed-status"
                >{t(EMBED_STATUS_TEXT[row.status])}</span
              >
            {/if}
          </li>
        {/each}
      </ul>
      {#if starred}
        <p class="font-embed-footnote">
          {t('* Probably not an open font. You are responsible for having the right to embed it.')}
          {t(
            'Some fonts allow embedding only for viewing, or not at all; Word and PowerPoint may then open the file read-only or not use the font.',
          )}
        </p>
      {/if}
    {/if}
    {#if subsetOption}
      <label class="font-embed-subset">
        <input
          type="checkbox"
          checked={setting?.subset ?? true}
          disabled={!setting}
          onchange={(event) => change({ subset: event.currentTarget.checked })}
        />
        <span>{t('Only the characters used')}</span>
      </label>
    {/if}
  {/if}
</div>

<style>
  .font-embed-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    font-size: var(--text-md);
    color: var(--text);
  }
  .font-embed-switch,
  .font-embed-subset {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .font-embed-rows {
    display: flex;
    flex-direction: column;
    max-height: 220px;
    margin: 0;
    padding: var(--space-1) 0;
    overflow-y: auto;
    list-style: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .font-embed-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3);
  }
  .font-embed-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .greyed .font-embed-name {
    color: var(--text-muted);
  }
  .font-embed-status {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-align: end;
  }
  .font-embed-access {
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .font-embed-access:hover {
    background: var(--hover);
  }
  .font-embed-note,
  .font-embed-footnote {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
</style>
