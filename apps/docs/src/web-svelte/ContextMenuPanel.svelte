<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render captured-target context menus with accessible submenus and observed viewport clamping. -->
<!-- Sparkle path ported from renderer/components/icons.tsx (Apache-2.0). -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { closeHistory } from '@tiptap/pm/history'
  import { htmlDir, platformShortcuts, type Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import {
    getActiveSubEditor,
    subscribeSubEditorState,
  } from '@gladoffice/docs-core/editor/active-editor'
  import { readClipboardPayload, pastePayload } from '@gladoffice/docs-core/editor/paste-actions'
  import { applySpellingSuggestion } from '@gladoffice/docs-core/editor/spell-replace'
  import type { SpellLanguages } from '@gladoffice/docs-core/shared/ipc'
  import type { EditorContextMenuProps } from '../renderer/context-menu-props'
  import { contextMenuItems, type ContextMenuItem } from '../renderer/context-menu-model'
  import { contextMenuPosition } from '../renderer/context-menu-position'
  import { spellcheckEnabled } from '../renderer/spellcheck-pref'

  let { props }: { props: EditorContextMenuProps & { lang: Lang } } = $props()
  const source = untrack(() => props.editor)
  const initial = source.state
  const documentKey = untrack(() => props.documentKey)
  const editorDom = source.view.dom
  let root: HTMLDivElement
  let submenuPanel = $state<HTMLDivElement>()
  let submenu = $state<string | null>(null)
  let revision = $state(0)
  let closed = $state(false)
  let busy = $state(false)
  let disposed = false
  let committed = false
  let spellLangs = $state<SpellLanguages | null>(null)
  let lookup = 0
  let pos = $state({ left: 8, top: 8, maxWidth: 240, maxHeight: 600 })
  let childPos = $state({ left: 8, top: 8, maxWidth: 240, maxHeight: 600 })
  const rtl = $derived(htmlDir(props.lang) === 'rtl')
  function targetValid(edit = false, selection = true) {
    return (
      props.editor === source &&
      !source.isDestroyed &&
      Object.is(documentKey, props.documentKey) &&
      (getActiveSubEditor() ?? source) === source &&
      source.state.doc === initial.doc &&
      (!selection || source.state.selection.eq(initial.selection)) &&
      (!edit || (props.canEdit !== false && !props.readOnly && source.isEditable))
    )
  }
  const valid = $derived.by(() => {
    void revision
    return !closed && !disposed && targetValid()
  })
  const writable = $derived.by(() => {
    void revision
    return valid && targetValid(true)
  })
  const initialItems = untrack(() => contextMenuItems(props, props.lang, source.isEditable, null))
  const items = $derived.by(() => {
    void revision
    return source.isDestroyed
      ? initialItems
      : contextMenuItems({ ...props, editor: source }, props.lang, writable, spellLangs)
  })
  const disabled = (item: ContextMenuItem) =>
    disposed ||
    closed ||
    !valid ||
    busy ||
    !!item.disabled ||
    (!!item.requiresAi && props.aiAvailable === false) ||
    (!!item.edit && !writable)
  $effect.pre(() => {
    if (props.aiAvailable !== false) return
    const focused = document.activeElement as HTMLElement | null
    const focusedAi =
      !!focused &&
      root?.contains(focused) &&
      (!!focused.closest('.gladoffice-ai') || focused.dataset.menuId?.startsWith('translate-'))
    if (submenu === 'translate') submenu = null
    if (focusedAi)
      void tick().then(() => {
        if (!disposed && !closed && document.activeElement === document.body)
          buttons(root)[0]?.focus()
      })
  })
  function restoreFocus() {
    if (!source.isDestroyed) (props.returnFocus ?? editorDom).focus({ preventScroll: true })
  }
  function close(focus = false, action = false) {
    if (closed || disposed) return
    committed = action
    closed = true
    lookup++
    if (focus) restoreFocus()
    props.onClose()
  }
  function outside(event: MouseEvent) {
    if (!root.contains(event.target as Node)) close()
  }
  const isVisible = (element: HTMLElement) => {
    for (let node: HTMLElement | null = element; node && node !== root; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') return false
    }
    return true
  }
  function buttons(menu: HTMLElement) {
    return [
      ...menu.querySelectorAll<HTMLButtonElement>('button[data-menu-id]:not(:disabled)'),
    ].filter((button) => button.closest('[role="menu"]') === menu && isVisible(button))
  }
  async function open(item: ContextMenuItem, focus = false) {
    if (!item.children || disabled(item)) return
    submenu = item.id
    await tick()
    if (!disposed && !closed && submenu === item.id && focus && submenuPanel)
      buttons(submenuPanel)[0]?.focus()
  }
  function returnToParent() {
    const id = submenu
    submenu = null
    root.querySelector<HTMLButtonElement>(`[data-menu-id="${id}"]`)?.focus()
  }
  let typed = ''
  let lastTyped = 0
  function keydown(event: KeyboardEvent) {
    if (event.isComposing || closed || disposed) return
    const current = (event.target as HTMLElement).closest?.('[role="menu"]') as HTMLElement | null
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (submenu) returnToParent()
      else close(true)
      return
    }
    if (!current || !root.contains(current)) return
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-menu-id]')
    const id = button?.dataset.menuId
    const item =
      items.find((entry) => entry.id === id) ??
      items.flatMap((entry) => entry.children ?? []).find((entry) => entry.id === id)
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft'
    if (event.key === forward && item?.children) {
      event.preventDefault()
      event.stopPropagation()
      void open(item, true)
      return
    }
    if (event.key === backward && current !== root) {
      event.preventDefault()
      event.stopPropagation()
      returnToParent()
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && item) {
      event.preventDefault()
      event.stopPropagation()
      if (item.children) void open(item, true)
      else void invoke(item)
      return
    }
    if (event.key === 'Tab') {
      close()
      return
    }
    const choices = buttons(current)
    const at = choices.indexOf(document.activeElement as HTMLButtonElement)
    let next = -1
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = choices.length - 1
    if (event.key === 'ArrowDown') next = (at + 1) % choices.length
    if (event.key === 'ArrowUp') next = (at - 1 + choices.length) % choices.length
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      typed = now - lastTyped < 700 ? typed + event.key : event.key
      lastTyped = now
      const query = [...typed].every((letter) => letter === typed[0]) ? typed[0] : typed
      const order = [...choices.slice(at + 1), ...choices.slice(0, at + 1)]
      const found = order.find((choice) =>
        (choice.querySelector('.ctx-label')?.textContent ?? '')
          .trim()
          .toLocaleLowerCase(props.lang)
          .startsWith(query.toLocaleLowerCase(props.lang)),
      )
      next = found ? choices.indexOf(found) : -1
    }
    if (next >= 0) {
      event.preventDefault()
      event.stopPropagation()
      choices[next]?.focus()
    }
  }
  function position() {
    if (!root || disposed || closed) return
    const viewport = { viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }
    const rect = root.getBoundingClientRect()
    pos = contextMenuPosition({
      x: props.menu.x,
      y: props.menu.y,
      width: rect.width || 240,
      height: rect.height,
      ...viewport,
    })
    if (submenuPanel && submenu) {
      const trigger = root
        .querySelector<HTMLButtonElement>(`[data-menu-id="${submenu}"]`)
        ?.getBoundingClientRect()
      const child = submenuPanel.getBoundingClientRect()
      if (trigger) {
        const width = child.width || 240
        const right = trigger.right - 4
        const left = trigger.left - width + 4
        const x = rtl
          ? left >= 8
            ? left
            : right
          : right + width <= window.innerWidth - 8
            ? right
            : left
        childPos = contextMenuPosition({
          x,
          y: trigger.top,
          width,
          height: child.height,
          ...viewport,
        })
      }
    }
  }
  $effect(() => {
    const child = submenuPanel
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(position)
    observer.observe(root)
    if (child) observer.observe(child)
    return () => observer.disconnect()
  })
  $effect(() => {
    void props.lang
    void props.menu.x
    void props.menu.y
    void submenu
    void spellLangs
    void tick().then(() => {
      if (!disposed) position()
    })
  })
  $effect(() => {
    const spell = props.menu.spell
    if (!spell || !writable || !spellcheckEnabled()) return
    const id = ++lookup
    void window.desktop
      ?.spellLanguages?.()
      .then((languages) => {
        if (!disposed && !closed && id === lookup && targetValid(true)) spellLangs = languages
      })
      .catch(() => undefined)
    return () => {
      lookup++
    }
  })
  async function invoke(item: ContextMenuItem) {
    if (disabled(item) || !targetValid(!!item.edit)) return
    if (item.paste) {
      busy = true
      try {
        const payload = await readClipboardPayload()
        if (disposed || closed || !targetValid(true)) return
        close(true, true)
        source.view.dispatch(closeHistory(source.state.tr))
        pastePayload(
          source,
          payload,
          item.paste === 'text' ? 'text' : undefined,
          () => committed && targetValid(true),
        )
        if (!source.isDestroyed) source.view.dispatch(closeHistory(source.state.tr))
      } catch {
        /* A denied clipboard leaves the captured selection intact. */
      } finally {
        if (!disposed) busy = false
      }
      return
    }
    close(true, true)
    if (item.requiresAi && props.aiAvailable === false) return
    if (item.edit) source.view.dispatch(closeHistory(source.state.tr))
    if (item.spelling) {
      const spell = props.menu.spell
      let expectedSelection = source.state.selection
      if (spell)
        applySpellingSuggestion(
          source,
          props.menu.pos ?? null,
          spell.word,
          item.spelling,
          window.desktop?.spellReplace,
          () =>
            committed && targetValid(true, false) && source.state.selection.eq(expectedSelection),
        )
      expectedSelection = source.state.selection
      return
    }
    try {
      if (item.dictionary) {
        const operation =
          item.dictionary.kind === 'add'
            ? window.desktop?.spellAddWord?.(item.dictionary.value as string)
            : item.dictionary.kind === 'ignore'
              ? window.desktop?.spellIgnoreWord?.(item.dictionary.value as string)
              : window.desktop?.spellSetLanguages?.(item.dictionary.value as string[])
        await operation
        if (committed && targetValid(true)) props.onRespell?.()
      } else {
        const result = item.run?.()
        if (item.edit && !source.isDestroyed) source.view.dispatch(closeHistory(source.state.tr))
        await result
      }
    } catch {
      /* Clipboard and dictionary services may be unavailable. */
    }
  }
  onMount(() => {
    const refresh = () => {
      revision++
    }
    source.on('transaction', refresh)
    source.on('update', refresh)
    source.on('destroy', refresh)
    const offSub = subscribeSubEditorState(refresh)
    const blur = () => close()
    const offChrome = window.desktop?.onChromePressed?.(blur)
    window.addEventListener('mousedown', outside)
    window.addEventListener('keydown', keydown)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', position)
    void tick().then(() => {
      if (!disposed && !closed) {
        position()
        buttons(root)[0]?.focus()
      }
    })
    return () => {
      disposed = true
      lookup++
      source.off('transaction', refresh)
      source.off('update', refresh)
      source.off('destroy', refresh)
      offSub()
      offChrome?.()
      window.removeEventListener('mousedown', outside)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', position)
      if (
        !closed &&
        (root.contains(document.activeElement) || document.activeElement === document.body)
      )
        restoreFocus()
    }
  })
</script>

{#snippet button(item: ContextMenuItem)}
  <button
    type="button"
    role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
    class={`ctx-item${item.ai ? ' gladoffice-ai' : ''}${item.strong ? ' ctx-item-strong' : ''}`}
    data-menu-id={item.id}
    disabled={disabled(item)}
    data-tip={item.ai ? translate(props.lang, 'appAiBadgeTip') : undefined}
    aria-haspopup={item.children ? 'menu' : undefined}
    aria-expanded={item.children ? submenu === item.id : undefined}
    aria-checked={item.checked}
    aria-current={item.current ? 'true' : undefined}
    style:text-align="start"
    onmouseenter={() => {
      if (item.children) void open(item)
      else if (items.some((entry) => entry.id === item.id)) submenu = null
    }}
    onclick={() => {
      if (item.children) void open(item, true)
      else void invoke(item)
    }}
  >
    <span
      class="ctx-label"
      style:margin-right="0"
      style:margin-inline-end="28px"
      style:padding-inline-start={item.indent ? `${item.indent}px` : undefined}>{item.label}</span
    >
    {#if item.ai}<span class="copilot-badge copilot-badge-menu"
        ><svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M 8 3.03 C 8 5.78 10.22 8 12.97 8 C 10.22 8 8 10.22 8 12.97 C 8 10.22 5.78 8 3.03 8 C 5.78 8 8 5.78 8 3.03 Z"
            fill="currentColor"
            stroke="none"
          /></svg
        ></span
      >{/if}
    {#if item.shortcut}<span class="ctx-key">{platformShortcuts(item.shortcut)}</span>{/if}
    {#if item.children}<span
        class="ctx-arrow"
        style:margin-left="0"
        style:margin-inline-start="6px"
        aria-hidden="true">{rtl ? '‹' : '›'}</span
      >{/if}
  </button>
{/snippet}

<div
  bind:this={root}
  class="ctx-menu"
  role="menu"
  tabindex="-1"
  dir={htmlDir(props.lang)}
  style:left="{pos.left}px"
  style:top="{pos.top}px"
  style:min-width="{Math.min(240, pos.maxWidth)}px"
  style:max-width="{pos.maxWidth}px"
  style:max-height="{pos.maxHeight}px"
  style:overflow-y="auto"
  oncontextmenu={(event) => event.preventDefault()}
>
  {#each items as item (item.id)}
    {#if item.separator}<div class="ctx-sep" role="separator"></div>
    {:else if item.children}
      <div
        class="ctx-item-wrap"
        role="presentation"
        onmouseleave={() => {
          if (!submenuPanel?.contains(document.activeElement)) submenu = null
        }}
      >
        {@render button(item)}
        {#if submenu === item.id && !disabled(item)}
          <div
            bind:this={submenuPanel}
            class="ctx-submenu ctx-submenu-scroll"
            role="menu"
            aria-label={item.label}
            style:position="fixed"
            style:left="{childPos.left}px"
            style:top="{childPos.top}px"
            style:max-width="{childPos.maxWidth}px"
            style:min-width="{Math.min(150, childPos.maxWidth)}px"
            style:max-height="{Math.min(320, childPos.maxHeight)}px"
          >
            {#each item.children as child (child.id)}{@render button(child)}{/each}
          </div>
        {/if}
      </div>
    {:else}{@render button(item)}{/if}
  {/each}
</div>
