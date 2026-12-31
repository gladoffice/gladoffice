<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trackWritable } from './editor-writable.svelte'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocDefaults, StyleInfo, StyleUpsert } from '@gladoffice/docx-engine'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import type { RibbonFormatState } from '../renderer/components/ribbon-format-state'
  import {
    activeStyleKey,
    allStyleEntries,
    collectUsedStyleIds,
    quickStyleEntries,
    styleKeyOf,
    styleLabel,
    type StyleMap,
  } from '../renderer/style-gallery'
  import { applyGalleryStyle } from '../renderer/style-actions'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { optionList } from '@gladoffice/ui/tab-keys'
  import StyleMenu from './StyleMenu.svelte'
  import StylePreview from './StylePreview.svelte'

  let {
    editor,
    styles,
    docDefaults,
    fs,
    canEdit,
    pending,
    lang,
    onUpsert,
    onNotice,
    onClose,
  }: {
    editor: Editor
    styles: StyleMap | undefined
    docDefaults?: DocDefaults
    fs: RibbonFormatState
    canEdit: boolean
    pending: Readonly<Record<string, StyleUpsert>>
    lang: Lang
    onUpsert(up: StyleUpsert): string | null
    onNotice(message: string): void
    onClose(): void
  } = $props()
  let query = $state('')
  let show = $state<'recommended' | 'all'>('recommended')
  let styleMenu = $state<ReturnType<typeof StyleMenu>>()
  const target = $derived(fs.sub ?? editor)
  const map = $derived(styles ?? new Map<string, StyleInfo>())
  const used = $derived(collectUsedStyleIds(fs.doc, map))
  const entries = $derived(show === 'all' ? allStyleEntries(map) : quickStyleEntries(map, used))
  const t: TFunc = (key, values) => translate(lang, key, values)
  const needle = $derived(query.trim().toLowerCase())
  const shown = $derived(
    needle
      ? entries.filter(
          (info) =>
            styleLabel(info, t).toLowerCase().includes(needle) ||
            info.name.toLowerCase().includes(needle) ||
            info.styleId.toLowerCase().includes(needle),
        )
      : entries,
  )
  const active = $derived(activeStyleKey(fs, styles))
  const writable = trackWritable(
    () => editor,
    () => target,
  )
  const editable = $derived(canEdit && writable.current)
  const canMutate = () =>
    canEdit && !editor.isDestroyed && editor.isEditable && !target.isDestroyed && target.isEditable
</script>

<aside class="styles-pane">
  <div class="nav-pane-head">
    <span class="nav-pane-title">{t('appStylesTitle')}</span>
    <button
      class="nav-pane-close"
      aria-label={t('appClose')}
      data-tip={t('appClose')}
      onclick={onClose}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width={(1.25 * 16) / 14}
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg
      >
    </button>
  </div>
  <input
    class="styles-pane-search"
    type="search"
    placeholder={t('ribbonStylesSearch')}
    aria-label={t('ribbonStylesSearch')}
    bind:value={query}
  />
  <div
    class="styles-pane-list"
    role="listbox"
    aria-label={t('appStylesTitle')}
    {@attach optionList}
  >
    {#each shown as info (styleKeyOf(info))}
      {@const key = styleKeyOf(info)}
      <button
        role="option"
        aria-selected={active === key}
        class={`style-card style-pane-card${active === key ? ' active' : ''}`}
        disabled={!editable || (info.type !== 'character' && !!fs.sub)}
        data-style-id={info.styleId}
        onpointerdown={(event) => keepDocumentFocus(target, event)}
        onmousedown={(event) => keepDocumentFocus(target, event)}
        onclick={() => {
          if (canMutate()) applyGalleryStyle(editor, fs.sub, info, styles, fs.charStyleId, onUpsert)
        }}
        oncontextmenu={(event) => styleMenu?.contextMenu(event, info)}
        onkeydown={(event) => styleMenu?.keyDown(event, info)}
      >
        <StylePreview {info} defaults={docDefaults} label={styleLabel(info, t)} />
        <span class="style-pane-kind" aria-hidden="true"
          >{info.type === 'character' ? 'a' : '¶'}</span
        >
      </button>
    {/each}
    {#if shown.length === 0}<div class="nav-empty">{t('ribbonStylesNoMatch')}</div>{/if}
  </div>
  <div class="styles-pane-foot gladoffice-form">
    <div class="select-field">
      {t('ribbonStylesShow')}
      <Select
        bind:value={show}
        label={t('ribbonStylesShow')}
        options={[
          { value: 'recommended', label: t('ribbonStylesShowRecommended') },
          { value: 'all', label: t('ribbonStylesShowAll') },
        ]}
      />
    </div>
    <button
      class="styles-pane-new"
      disabled={!editable || !!fs.sub}
      onclick={(event) => styleMenu?.create('paragraph', event.currentTarget)}
      >{t('ribbonStyleNew')}</button
    >
  </div>
  <StyleMenu
    bind:this={styleMenu}
    {editor}
    styles={map}
    {fs}
    {canEdit}
    {editable}
    {pending}
    {lang}
    {onUpsert}
    {onNotice}
  />
</aside>
