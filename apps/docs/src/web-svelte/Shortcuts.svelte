<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { SHORTCUT_GROUPS, SHORTCUTS, shortcutKeys } from '../renderer/shortcuts'
  import Dialog from './Dialog.svelte'
  let {
    lang,
    aiAvailable = false,
    onClose,
  }: { lang: Lang; aiAvailable?: boolean; onClose(): void } = $props()
  let query = $state('')
  const t = (key: StringKey) => translate(lang, key)
  const needle = $derived(query.trim().toLowerCase())
  const rows = $derived(
    // AI commands stay hidden until a provider is configured (editors.md)
    SHORTCUTS.filter((def) => aiAvailable || !def.ai)
      .map((def) => ({
        id: def.id,
        group: def.group,
        label: t(def.labelKey) + (def.labelSuffix ?? ''),
        keys: shortcutKeys(def, undefined, lang),
      }))
      .filter(
        (row) =>
          !needle ||
          row.label.toLowerCase().includes(needle) ||
          row.keys.toLowerCase().includes(needle),
      ),
  )
</script>

<Dialog {lang} label={t('appScTitle')} class="modal-shortcuts" {onClose}>
  <input
    type="search"
    class="sc-filter"
    placeholder={t('appScFilter')}
    aria-label={t('appScFilter')}
    bind:value={query}
  />
  <div class="sc-list">
    {#each SHORTCUT_GROUPS as group (group.id)}
      {@const groupRows = rows.filter((row) => row.group === group.id)}
      {#if groupRows.length}
        <section class="sc-group">
          <h3>{t(group.labelKey)}</h3>
          {#each groupRows as row (row.id)}<div class="sc-row">
              <span class="sc-label">{row.label}</span><kbd class="sc-keys">{row.keys}</kbd>
            </div>{/each}
        </section>
      {/if}
    {/each}
    {#if rows.length === 0}<p class="sc-empty">{t('appScNone')}</p>{/if}
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" class="gladoffice-dialog-primary" onclick={onClose}
      >{t('appClose')}</button
    >
  </div>
</Dialog>
