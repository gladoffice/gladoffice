<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { closeHistory } from '@tiptap/pm/history'
  import { htmlDir, platformShortcuts, type Lang } from '@gladoffice/i18n'
  import {
    getActiveSubEditor,
    subscribeSubEditorState,
  } from '@gladoffice/docs-core/editor/active-editor'
  import { readClipboardPayload, pastePayload } from '@gladoffice/docs-core/editor/paste-actions'
  import type { EditorContextMenuProps } from '../renderer/context-menu-props'
  import { contextMenuItems, type ContextMenuItem } from '../renderer/context-menu-model'
  import { menuAt, submenuOf } from '@gladoffice/ui/menu-position'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  import { isComposing } from '@gladoffice/ui/composing'
  import { sayPasteKeys } from './paste-keys'

  let { props }: { props: EditorContextMenuProps & { lang: Lang } } = $props()
  const source = untrack(() => props.editor)
  // the right-click's state: a menu that loaded late never acts on a selection an edit
  // put in the meantime
  const initial = untrack(() => props.menu.state) ?? source.state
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
  const rtl = $derived(htmlDir(props.lang) === 'rtl')
  function targetValid(edit = false) {
    return (
      props.editor === source &&
      !source.isDestroyed &&
      Object.is(documentKey, props.documentKey) &&
      (getActiveSubEditor() ?? source) === source &&
      source.state.doc === initial.doc &&
      source.state.selection.eq(initial.selection) &&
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
  const initialItems = untrack(() => contextMenuItems(props, props.lang, source.isEditable))
  const items = $derived.by(() => {
    void revision
    return source.isDestroyed
      ? initialItems
      : contextMenuItems({ ...props, editor: source }, props.lang, writable)
  })
  const mark = lazyPart(async () => ({
    default: await loadAiMark(),
  }))
  // the decorative AI mark: its width is held while it loads; a failed load leaves the items
  // without it and shows no toast (ai.md, The AI mark)
  let markFailed = $state(false)
  const ai = $derived(
    items.some((item) => item.ai) ? mark.need(() => (markFailed = true)) : undefined,
  )
  const disabled = (item: ContextMenuItem) =>
    disposed ||
    closed ||
    (!valid && !item.spelling) ||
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
    if (focus) restoreFocus()
    props.onClose()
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
    if (isComposing(event) || closed || disposed) return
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
    if (event.key === 'ArrowUp') next = at <= 0 ? choices.length - 1 : at - 1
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
  async function invoke(item: ContextMenuItem) {
    if (disabled(item) || (!item.spelling && !targetValid(!!item.edit))) return
    if (item.paste) {
      busy = true
      try {
        const payload = await readClipboardPayload()
        if (disposed || closed || !targetValid(true)) return
        close(true, true)
        if (payload.refused) return sayPasteKeys(props.lang)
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
    // a header, footer or text box closes when the body takes the focus: give it back to the
    // editor that holds the misspelled word
    const holder = item.spelling ? props.menu.spell?.editor : undefined
    close(!holder, true)
    if (holder && !holder.isDestroyed) holder.view.focus()
    if (item.requiresAi && props.aiAvailable === false) return
    if (item.edit) source.view.dispatch(closeHistory(source.state.tr))
    try {
      const result = item.run?.()
      if (item.edit && !source.isDestroyed) source.view.dispatch(closeHistory(source.state.tr))
      await result
    } catch {
      /* Clipboard services may be unavailable. */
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
    const offPress = onPressOutside(
      () => root,
      () => close(),
      // the ribbon takes the mousedown off a press, to keep the focus in the document
      { event: 'both', capture: false, blur: true },
    )
    window.addEventListener('keydown', keydown)
    // A mouse-opened menu holds the focus itself, so no entry looks keyboard-focused until
    // an arrow key picks one; a browser's own guess at a script focus showed the ring on
    // some right-clicks (docs/spec/docs-context-menu-ui.md). focusVisible is missing from
    // TypeScript's DOM types.
    const keyboardOpen = untrack(() => props.menu.keyboard) === true
    void tick().then(() => {
      if (disposed || closed) return
      if (keyboardOpen) buttons(root)[0]?.focus({ focusVisible: true } as FocusOptions)
      else root.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
    })
    return () => {
      disposed = true
      source.off('transaction', refresh)
      source.off('update', refresh)
      source.off('destroy', refresh)
      offSub()
      offPress()
      window.removeEventListener('keydown', keydown)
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
    data-command={`context.${item.id}`}
    disabled={disabled(item)}
    data-tip={item.ai ? (ai?.aiMarkTip(props.lang) ?? '') : undefined}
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
    {#if item.ai && ai}<ai.default lang={props.lang} />{:else if item.ai && !markFailed}<span
        style="display:inline-block;width:14px"
        aria-hidden="true"
      ></span>{/if}
    {#if item.shortcut}<span class="ctx-key">{platformShortcuts(item.shortcut, props.lang)}</span
      >{/if}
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
  style:min-width="min(240px, calc(100vw - 16px))"
  {@attach menuAt({ x: props.menu.x, y: props.menu.y }, { rtl })}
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
            style:min-width="min(150px, calc(100vw - 16px))"
            {@attach (node) =>
              submenuOf(node.parentElement?.querySelector(`[data-menu-id="${item.id}"]`), { rtl })(
                node,
              )}
          >
            {#each item.children as child (child.id)}{@render button(child)}{/each}
          </div>
        {/if}
      </div>
    {:else}{@render button(item)}{/if}
  {/each}
</div>
