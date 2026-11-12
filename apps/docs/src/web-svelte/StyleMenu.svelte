<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- The style context menu (Modify…, Update to match selection, New style…) and its
     Style dialog, shared by the Home style gallery and the Styles pane. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import { pendingHeadingLevel, type StyleInfo, type StyleUpsert } from '@gladoffice/docx-engine'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import type { RibbonFormatState } from '../renderer/components/ribbon-format-state'
  import { missingBuiltInUpsert, styleLabel, type StyleMap } from '../renderer/style-gallery'
  import { applyParagraphStyleId } from '../renderer/style-actions'
  import {
    FORMAT_FIELDS,
    formValuesOf,
    selectionFormValues,
    upsertFromForm,
    type StyleFormValues,
  } from '../renderer/style-form'
  import { focusDocumentNow } from '../renderer/ribbon-focus'
  import { documentFonts } from '../renderer/gladoffice-fonts'
  import { docsDialogs } from './docs-dialogs'

  let {
    editor,
    styles,
    fs,
    canEdit,
    editable,
    pending,
    lang,
    onUpsert,
    onNotice,
  }: {
    editor: Editor
    styles: StyleMap
    fs: RibbonFormatState
    canEdit: boolean
    /** the document and the current target accept edits */
    editable: boolean
    pending: Readonly<Record<string, StyleUpsert>>
    lang: Lang
    onUpsert(up: StyleUpsert): string | null
    onNotice(message: string): void
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  const target = $derived(fs.sub ?? editor)
  let menu = $state<{ x: number; y: number; info: StyleInfo; opener: HTMLElement } | null>(null)
  let dialog = $state<{
    target: StyleInfo | null
    initial: StyleFormValues
    opener?: HTMLElement
  } | null>(null)
  const canMutate = () =>
    canEdit && !editor.isDestroyed && editor.isEditable && !target.isDestroyed && target.isEditable
  $effect(() => {
    void [editor, target]
    menu = null
    dialog = null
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
        event.stopPropagation()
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
  function openAt(info: StyleInfo, opener: HTMLElement, x: number, y: number) {
    if (!canMutate() || (fs.sub && info.type !== 'character')) return
    menu = { x, y, info, opener }
    menuPosition = { left: x, top: y }
  }
  export const isOpen = () => !!menu
  /** a style card's right-click; the menu key and Shift+F10 arrive without a pointer */
  export function contextMenu(event: MouseEvent, info: StyleInfo) {
    event.preventDefault()
    const opener = event.currentTarget as HTMLElement
    if (event.clientX === 0 && event.clientY === 0) {
      const rect = opener.getBoundingClientRect()
      openAt(info, opener, rect.left, rect.bottom)
    } else openAt(info, opener, event.clientX, event.clientY)
  }
  /** the menu key and Shift+F10 on a focused style card */
  export function keyDown(event: KeyboardEvent, info: StyleInfo) {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    event.preventDefault()
    const opener = event.currentTarget as HTMLElement
    const rect = opener.getBoundingClientRect()
    openAt(info, opener, rect.left, rect.bottom)
  }
  /** modifying a built-in the document lacks adds Word's definition first */
  function modify(up: StyleUpsert): string | null {
    const definition = missingBuiltInUpsert(up, styles)
    return (definition && onUpsert(definition)) || onUpsert(up)
  }
  function updateFromSelection(info: StyleInfo) {
    menu = null
    if (!canMutate()) return
    const values = selectionFormValues(
      editor,
      fs,
      styles,
      info.type === 'character' ? 'character' : 'paragraph',
    )
    if (!modify(upsertFromForm(info.styleId, values, FORMAT_FIELDS, false)))
      onNotice(t('appStyleUpdated', { name: styleLabel(info, t) }))
  }
  function submit(up: StyleUpsert) {
    if (!dialog || !canMutate()) return
    const previous = dialog.target
    dialog = null
    if ((previous ? modify : onUpsert)(up)) return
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
        (id) => styles.get(id),
      )
      applyParagraphStyleId(editor, up.styleId, level ?? null)
    }
    onNotice(t('appStyleCreated', { name: up.name ?? up.styleId }))
  }
  /** New style…: the dialog starts from the selection's formatting */
  export function create(type: StyleFormValues['type'], opener?: HTMLElement) {
    const from = menu?.opener ?? opener
    menu = null
    if (canMutate())
      dialog = {
        target: null,
        initial: selectionFormValues(editor, fs, styles, type),
        opener: from,
      }
  }
  // loads when it first opens (editors.md, Docs, First open)
  const StyleDialog = $derived(docsDialogs.style.component)
</script>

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
      class="ctx-menu style-menu"
      role="menu"
      tabindex="-1"
      style:left={`${menuPosition.left}px`}
      style:top={`${menuPosition.top}px`}
      onmousedown={(event) => event.stopPropagation()}
      oncontextmenu={(event) => event.preventDefault()}
      onkeydown={menuKey}
    >
      <button
        role="menuitem"
        class="ctx-item"
        onclick={() => {
          if (menu && canMutate()) {
            // the name box shows the name the menu shows; an untouched name is not written
            const initial = { ...formValuesOf(menu.info), name: styleLabel(menu.info, t) }
            dialog = { target: menu.info, initial, opener: menu.opener }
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
  {#if docsDialogs.style.need() && StyleDialog}<StyleDialog
      target={dialog.target}
      initial={dialog.initial}
      {styles}
      {pending}
      {lang}
      canEdit={editable}
      returnFocus={dialog.opener}
      documentFamilies={() => documentFonts(editor)}
      onSubmit={submit}
      onClose={() => {
        dialog = null
      }}
    />{/if}
{/if}
