<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { pasteFromClipboard } from '@gladoffice/docs-core/editor/paste-actions'
  import type { PasteMode } from '@gladoffice/docs-core/editor/paste-options'
  import type { PainterState } from '../renderer/format-painter'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'
  import { docsDialogs } from './docs-dialogs'
  import { sayPasteKeys } from './paste-keys'
  import Icon from './ClipboardIcon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { menuRowsKey } from '@gladoffice/ui/svelte/menu'

  let {
    editor,
    lang,
    hasDoc,
    canEdit,
    painter,
    painterAllowed,
    onPainterClick,
    onPainterDoubleClick,
    open,
    onOpen,
    onPasteDefaults,
  }: {
    editor: Editor
    lang: Lang
    hasDoc: boolean
    canEdit: boolean
    painter: PainterState | null
    painterAllowed: boolean
    onPainterClick(): void
    onPainterDoubleClick(): void
    open: boolean
    onOpen(open: boolean): void
    onPasteDefaults?: () => void
  } = $props()
  const modes: readonly [PasteMode, StringKey][] = [
    ['source', 'appPasteKeepSource'],
    ['merge', 'appPasteMergeFormat'],
    ['text', 'appPasteTextOnly'],
  ]
  let trigger = $state<HTMLButtonElement>()
  let menu = $state<HTMLElement>()
  let live = $state(false)
  let writable = $state(false)
  let special = $state(false)
  const editable = $derived(hasDoc && canEdit && writable)
  const painterLabel = $derived(
    translate(lang, painter ? 'ribbonPainterActiveTip' : 'ribbonPainterTip'),
  )
  $effect(() => {
    const current = editor
    special = false
    const refresh = () => {
      live = !current.isDestroyed
      writable = live && current.isEditable
    }
    refresh()
    current.on('update', refresh)
    current.on('destroy', refresh)
    return () => {
      current.off('update', refresh)
      current.off('destroy', refresh)
    }
  })
  $effect(() => {
    if (open && !editable) onOpen(false)
  })
  $effect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return
      event.preventDefault()
      onOpen(false)
      trigger?.focus()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  })
  /** The shared menu keys, on the button too: its first arrow opens the menu and goes in. */
  async function menuKey(event: KeyboardEvent) {
    if (isComposing(event)) return
    if (event.target === trigger) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      if (!open) onOpen(true)
      await tick()
    }
    if (!menu || (event.target !== trigger && !menu.contains(event.target as Node))) return
    const close = (refocus: boolean) => {
      onOpen(false)
      if (refocus) trigger?.focus({ preventScroll: true })
    }
    menuRowsKey(event, close, [...menu.querySelectorAll('button')])
  }

  function paste(mode?: PasteMode) {
    onOpen(false)
    if (editable)
      void pasteFromClipboard(editor, mode, undefined, () => {
        editor.commands.focus()
        sayPasteKeys(lang)
      })
  }
  function clipboard(action: 'cut' | 'copy') {
    if (!hasDoc || editor.isDestroyed || (action === 'cut' && !editable)) return
    editor.view.dom.ownerDocument.execCommand(action)
    editor.commands.focus()
  }
  function portal(node: HTMLDivElement) {
    const focused = node.ownerDocument.activeElement as HTMLElement | null
    node.ownerDocument.body.append(node)
    // Moving a modal <dialog> takes it out of the top layer (no Escape, no inert page):
    // make it modal again where it now lives. Removing `open` fires no close event.
    for (const dialog of node.querySelectorAll<HTMLDialogElement>('dialog[open]')) {
      dialog.removeAttribute('open')
      dialog.showModal()
    }
    if (focused && node.contains(focused)) focused.focus({ preventScroll: true })
    return { destroy: () => node.remove() }
  }
  // loads when it first opens (editors.md, Docs, First open)
  const PasteSpecial = $derived(docsDialogs.pasteSpecial.component)
</script>

<!-- The host supplies .ribbon-group so both mounting paths preserve the ribbon layout. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="ribbon-group-items"
  onpointerdown={(event) => keepDocumentFocus(editor, event)}
  onmousedown={(event) => keepDocumentFocus(editor, event)}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="rb-split-wrap rb-big-split" onkeydown={menuKey}>
    <button
      class="rb-big"
      disabled={!editable}
      aria-label={translate(lang, 'ribbonPaste')}
      data-command="home.paste"
      onclick={() => paste()}
    >
      <span class="rb-big-icon"><Icon kind="paste" size={28} /></span>
    </button>
    <button
      class={`rb-big-split-caret ${open ? 'active' : ''}`}
      disabled={!editable}
      aria-haspopup="menu"
      aria-expanded={open}
      data-testid="ribbon-paste-menu"
      data-command="home.paste-menu"
      bind:this={trigger}
      onclick={() => onOpen(!open)}
    >
      <span>{translate(lang, 'ribbonPaste')}</span>
      <span class="rb-caret-inline"><Icon kind="caret" size={10} /></span>
    </button>
    {#if open}
      <div data-rb-panel="" class="spacing-menu paste-menu" role="menu" bind:this={menu}>
        {#each modes as [mode, key] (mode)}
          <button role="menuitem" data-command={`home.paste-${mode}`} onclick={() => paste(mode)}
            ><Icon kind={mode} size={16} />{translate(lang, key)}</button
          >
        {/each}
        <div class="spacing-menu-sep"></div>
        <button
          role="menuitem"
          data-command="home.paste-special"
          onclick={() => {
            onOpen(false)
            special = true
          }}
        >
          {translate(lang, 'ribbonPasteSpecial')}
        </button>
        {#if onPasteDefaults}
          <button
            role="menuitem"
            data-command="home.set-default-paste"
            onclick={() => {
              onOpen(false)
              onPasteDefaults?.()
            }}
          >
            {translate(lang, 'ribbonSetDefaultPaste')}
          </button>
        {/if}
      </div>
    {/if}
  </div>
  <div class="rb-col">
    <button
      class="rb-small"
      disabled={!editable}
      data-tip={translate(lang, 'ribbonCutTip')}
      aria-label={translate(lang, 'ribbonCutTip')}
      data-command="home.cut"
      onclick={() => clipboard('cut')}><Icon kind="cut" /></button
    >
    <button
      class="rb-small"
      disabled={!hasDoc || !live}
      data-tip={translate(lang, 'ribbonCopyTip')}
      aria-label={translate(lang, 'ribbonCopyTip')}
      data-command="home.copy"
      onclick={() => clipboard('copy')}><Icon kind="copy" /></button
    >
    <button
      class={`rb-small ${painter ? 'active' : ''}`}
      disabled={!editable || !painterAllowed}
      aria-pressed={!!painter}
      data-tip={painterLabel}
      aria-label={painterLabel}
      data-command="home.format-painter"
      onclick={onPainterClick}
      ondblclick={onPainterDoubleClick}><Icon kind="painter" /></button
    >
  </div>
</div>
<div class="ribbon-group-label">{translate(lang, 'ribbonGroupClipboard')}</div>
{#if special && live}
  <div use:portal>
    {#if docsDialogs.pasteSpecial.need() && PasteSpecial}<PasteSpecial
        {editor}
        {lang}
        onClose={() => (special = false)}
        returnFocus={trigger}
      />{/if}
  </div>
{/if}
