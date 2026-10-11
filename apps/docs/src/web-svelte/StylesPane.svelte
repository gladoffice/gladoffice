<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import {
    pendingHeadingLevel,
    type DocDefaults,
    type StyleInfo,
    type StyleUpsert,
  } from '@gladoffice/docx-engine'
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
  import { applyGalleryStyle, applyParagraphStyleId } from '../renderer/style-actions'
  import {
    FORMAT_FIELDS,
    formValuesOf,
    selectionFormValues,
    upsertFromForm,
    type StyleFormValues,
  } from '../renderer/style-form'
  import { focusDocumentNow, keepDocumentFocus } from '../renderer/ribbon-focus'
  import StyleDialog from './StyleDialog.svelte'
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
  let menu = $state<{ x: number; y: number; info: StyleInfo; opener: HTMLElement } | null>(null)
  let dialog = $state<{
    target: StyleInfo | null
    initial: StyleFormValues
    opener?: HTMLElement
  } | null>(null)
  let writable = $state(false)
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
  const editable = $derived(canEdit && writable)
  const canMutate = () =>
    canEdit && !editor.isDestroyed && editor.isEditable && !target.isDestroyed && target.isEditable
  $effect(() => {
    const main = editor
    const current = target
    menu = null
    dialog = null
    const refresh = () => {
      writable = !main.isDestroyed && main.isEditable && !current.isDestroyed && current.isEditable
    }
    refresh()
    main.on('update', refresh)
    main.on('destroy', refresh)
    if (current !== main) {
      current.on('update', refresh)
      current.on('destroy', refresh)
    }
    return () => {
      main.off('update', refresh)
      main.off('destroy', refresh)
      if (current !== main) {
        current.off('update', refresh)
        current.off('destroy', refresh)
      }
    }
  })
  $effect(() => {
    if (!editable) {
      menu = null
      dialog = null
    }
  })
  let menuElement = $state<HTMLDivElement>()
  let menuPosition = $state({ left: 0, top: 0 })
  // the open menu stays inside the window and takes focus, as other Docs menus do
  $effect(() => {
    if (!menu || !menuElement) return
    const { width, height } = menuElement.getBoundingClientRect()
    menuPosition = {
      left: Math.max(0, Math.min(menu.x, window.innerWidth - width)),
      top: Math.max(0, Math.min(menu.y, window.innerHeight - height)),
    }
    menuElement.querySelector<HTMLButtonElement>('button')?.focus()
  })
  function menuKey(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !menuElement) return
    event.preventDefault()
    const items = [...menuElement.querySelectorAll<HTMLButtonElement>('button')]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  $effect(() => {
    if (!menu) return
    const close = () => {
      menu = null
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        const opener = menu?.opener
        close()
        if (opener?.isConnected) opener.focus({ preventScroll: true })
      }
    }
    window.addEventListener('blur', close)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', escape, true)
    }
  })
  function openMenu(event: MouseEvent, info: StyleInfo) {
    event.preventDefault()
    if (!canMutate() || (fs.sub && info.type !== 'character')) return
    menu = { x: event.clientX, y: event.clientY, info, opener: event.currentTarget as HTMLElement }
    menuPosition = { left: event.clientX, top: event.clientY }
  }
  function updateFromSelection(info: StyleInfo) {
    menu = null
    if (!canMutate()) return
    const values = selectionFormValues(
      editor,
      fs,
      map,
      info.type === 'character' ? 'character' : 'paragraph',
    )
    if (!onUpsert(upsertFromForm(info.styleId, values, FORMAT_FIELDS, false)))
      onNotice(t('appStyleUpdated', { name: styleLabel(info, t) }))
  }
  function submit(up: StyleUpsert) {
    if (!dialog || !canMutate()) return
    const previous = dialog.target
    dialog = null
    if (onUpsert(up)) return
    if (previous) {
      onNotice(t('appStyleUpdated', { name: up.name ?? styleLabel(previous, t) }))
      return
    }
    // Enter in the dialog's name box lands here: focus now, not a frame later over the next control.
    if (up.type === 'character') {
      focusDocumentNow(target)
      target.chain().setMark('docTextStyle', { styleId: up.styleId }).run()
    } else if (!fs.sub) {
      focusDocumentNow(editor)
      const level = pendingHeadingLevel(
        up.styleId,
        (id) => (id === up.styleId ? up : pending[id]),
        (id) => map.get(id),
      )
      applyParagraphStyleId(editor, up.styleId, level ?? null)
    }
    onNotice(t('appStyleCreated', { name: up.name ?? up.styleId }))
  }
  function create(type: StyleFormValues['type']) {
    const opener = menu?.opener
    menu = null
    if (canMutate())
      dialog = { target: null, initial: selectionFormValues(editor, fs, map, type), opener }
  }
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
  <div class="styles-pane-list" role="listbox" aria-label={t('appStylesTitle')}>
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
          if (canMutate()) applyGalleryStyle(editor, fs.sub, info, styles, fs.charStyleId)
        }}
        oncontextmenu={(event) => openMenu(event, info)}
      >
        <StylePreview {info} defaults={docDefaults} label={styleLabel(info, t)} />
        <span class="style-pane-kind" aria-hidden="true"
          >{info.type === 'character' ? 'a' : '¶'}</span
        >
      </button>
    {/each}
    {#if shown.length === 0}<div class="nav-empty">{t('ribbonStylesNoMatch')}</div>{/if}
  </div>
  <div class="styles-pane-foot">
    <label
      >{t('ribbonStylesShow')}
      <select bind:value={show}>
        <option value="recommended">{t('ribbonStylesShowRecommended')}</option>
        <option value="all">{t('ribbonStylesShowAll')}</option>
      </select>
    </label>
    <button
      class="styles-pane-new"
      disabled={!editable || !!fs.sub}
      onclick={() => create('paragraph')}>{t('ribbonStyleNew')}</button
    >
  </div>
  {#if menu}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="styles-pane-menu-backdrop"
      onmousedown={() => {
        menu = null
      }}
      oncontextmenu={(event) => {
        event.preventDefault()
        menu = null
      }}
    >
      <div
        bind:this={menuElement}
        class="ctx-menu"
        role="menu"
        tabindex="-1"
        style:left={`${menuPosition.left}px`}
        style:top={`${menuPosition.top}px`}
        onmousedown={(event) => event.stopPropagation()}
        onkeydown={menuKey}
      >
        <button
          role="menuitem"
          class="ctx-item"
          onclick={() => {
            if (menu && canMutate()) {
              dialog = { target: menu.info, initial: formValuesOf(menu.info), opener: menu.opener }
              menu = null
            }
          }}><span class="ctx-label">{t('ribbonStyleModify')}</span></button
        >
        <button
          role="menuitem"
          class="ctx-item"
          onclick={() => {
            if (menu) updateFromSelection(menu.info)
          }}><span class="ctx-label">{t('ribbonStyleUpdateFromSelection')}</span></button
        >
        <button
          role="menuitem"
          class="ctx-item"
          onclick={() => create(menu?.info.type === 'character' ? 'character' : 'paragraph')}
          ><span class="ctx-label">{t('ribbonStyleNew')}</span></button
        >
      </div>
    </div>
  {/if}
  {#if dialog}
    <StyleDialog
      target={dialog.target}
      initial={dialog.initial}
      styles={map}
      {pending}
      {lang}
      canEdit={editable}
      returnFocus={dialog.opener}
      onSubmit={submit}
      onClose={() => {
        dialog = null
      }}
    />
  {/if}
</aside>
