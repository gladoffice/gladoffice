<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { isRtlUiLang } from '@gladoffice/docs-core/editor/direction'
  import { subscribeSubEditorState } from '@gladoffice/docs-core/editor/active-editor'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    createMarkdownCommands,
    type MarkdownCommandId,
    type MarkdownCommandTarget,
    type MarkdownBlockState,
  } from '../renderer/markdown-commands'
  import {
    markdownStyles,
    markdownInline,
    markdownBlocks,
    markdownSlash,
    markdownLabel,
    filterMarkdownTools,
    markdownSlashMatch,
    markdownPopupPosition,
    createMarkdownInsertRequest,
    type MarkdownToolsProps,
    type MarkdownToolId,
    type MarkdownSlashMatch,
  } from '../renderer/markdown-tools'
  // the toolbar shows with a Markdown file: its style field loads Select while idle
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'

  let props: MarkdownToolsProps = $props()
  const id = $props.id()
  const t = (key: StringKey) => translate(props.lang, key)
  const commands = createMarkdownCommands(
    () => props.editor,
    () => props.canEdit,
    () => props.documentKey,
  )
  let disposed = false
  let wrap: HTMLElement
  let panel: HTMLElement | undefined = $state()
  let blockPanel: HTMLElement | undefined = $state()
  let selected = $state.raw<MarkdownBlockState | null>(null)
  let permitted = $state<Record<string, boolean>>({})
  let styleTarget: MarkdownCommandTarget | null = null
  let hovered = $state.raw<MarkdownCommandTarget | null>(null)
  let blockTarget = $state.raw<MarkdownCommandTarget | null>(null)
  let dragTarget: MarkdownCommandTarget | null = null
  let launcher: HTMLElement | null = null
  let slash = $state.raw<MarkdownSlashMatch | null>(null)
  let dismissed: MarkdownSlashMatch | null = null
  let active = $state('text')
  let popup = $state({ left: 8, top: 8 })
  let gutter = $state({ left: 8, top: 8 })
  let blockAnchor: DOMRect | null = null
  const rtl = $derived(isRtlUiLang(props.lang))
  /** the block style the style select shows: the current block's kind, else Text */
  const shownStyle = $derived<string>(
    selected && markdownStyles.some((item) => item.id === selected?.kind) ? selected.kind : 'text',
  )
  const results = $derived(slash ? filterMarkdownTools(props.lang, slash.query) : [])
  const activeResults = $derived(results.filter((item) => permitted[item.id]))
  const ownDragType = 'application/x-gladoffice-markdown-block'

  function host(id: MarkdownToolId) {
    return id === 'table'
      ? props.onInsertTable
      : id === 'image'
        ? props.onInsertImage
        : id === 'equation'
          ? props.onInsertEquation
          : undefined
  }
  function allowed(id: MarkdownToolId, target?: MarkdownCommandTarget | null) {
    if (target && !targetCurrent(target)) return false
    if (['table', 'image', 'equation'].includes(id))
      return !!host(id) && commands.canExecute('add-below', target ?? undefined)
    return commands.canExecute(id as MarkdownCommandId, target ?? undefined)
  }
  function targetCurrent(target: MarkdownCommandTarget) {
    return (
      commands.canExecute('add-below', target) &&
      target.editor.state.selection.eq(target.state.selection)
    )
  }
  function capture() {
    return commands.capture()
  }
  function sameSlash(a: MarkdownSlashMatch | null, b: MarkdownSlashMatch | null) {
    return (
      !!a &&
      !!b &&
      a.target.editor === b.target.editor &&
      a.target.state.doc === b.target.state.doc &&
      a.range.from === b.range.from &&
      a.range.to === b.range.to
    )
  }
  function closeSlash() {
    dismissed = slash
    slash = null
  }
  function closeBlocks(restore = false) {
    blockTarget = null
    if (restore && launcher?.isConnected) launcher.focus()
  }
  function closeAll() {
    closeSlash()
    closeBlocks()
    dragTarget = null
  }
  function refresh(readSlash = true) {
    if (disposed) return
    selected = commands.state()
    permitted = Object.fromEntries(
      [...markdownSlash, ...markdownInline, ...markdownBlocks].map((item) => [
        item.id,
        allowed(item.id),
      ]),
    )
    if (!selected || !commands.canExecute('add-below')) {
      hovered = null
      closeAll()
      return
    }
    if (blockTarget && !targetCurrent(blockTarget)) closeBlocks()
    if (hovered && !targetCurrent(hovered)) hovered = null
    if (dragTarget && !targetCurrent(dragTarget)) dragTarget = null
    const target = capture()
    if (!hovered) hovered = target
    if (readSlash && target && props.editor) {
      const next = markdownSlashMatch(props.editor, target)
      if (!sameSlash(next, dismissed)) {
        if (next?.query !== slash?.query)
          active =
            filterMarkdownTools(props.lang, next?.query ?? '').find((item) => permitted[item.id])
              ?.id ?? ''
        slash = next
      }
    }
    positionGutter()
  }
  function viewport() {
    const view = props.editor?.view.dom.ownerDocument.defaultView
    return { width: view?.innerWidth ?? 1024, height: view?.innerHeight ?? 768 }
  }
  function selectionRect(owner: Editor) {
    try {
      return owner.view.coordsAtPos(owner.state.selection.from)
    } catch {
      return owner.view.dom.getBoundingClientRect()
    }
  }
  function positionGutter() {
    const owner = props.editor
    if (!owner || owner.isDestroyed || !hovered) return
    const node = owner.view.nodeDOM(hovered.from)
    if (!(node instanceof HTMLElement)) return
    const rect = node.getBoundingClientRect()
    const width = viewport().width
    gutter = {
      left: Math.max(8, Math.min(rtl ? rect.right + 4 : rect.left - 60, width - 64)),
      top: Math.max(8, Math.min(rect.top, viewport().height - 36)),
    }
  }
  function reposition() {
    const owner = props.editor
    const element = slash ? panel : blockPanel
    if (!owner || owner.isDestroyed || !element) return
    const anchor = slash ? selectionRect(owner) : blockAnchor
    if (!anchor) return
    const rect = element.getBoundingClientRect()
    popup = markdownPopupPosition(anchor, rect.width || 240, rect.height || 320, viewport(), rtl)
  }
  $effect(() => {
    void slash
    void blockTarget
    void props.lang
    void tick().then(() => {
      if (!disposed) reposition()
    })
  })
  $effect(() => {
    void props.onInsertTable
    void props.onInsertImage
    void props.onInsertEquation
    untrack(() => refresh(false))
  })
  // a save under another name makes the host's file record anew with the same key
  const documentKey = $derived(props.documentKey)
  $effect(() => {
    void documentKey
    void props.canEdit
    untrack(() => {
      closeAll()
      refresh(false)
    })
  })
  $effect(() => {
    if (slash && !activeResults.some((item) => item.id === active))
      active = activeResults[0]?.id ?? ''
  })
  $effect(() => {
    const owner = props.editor
    if (!owner || owner.isDestroyed || !slash) return
    const dom = owner.view.dom
    const attrs = ['aria-controls', 'aria-activedescendant']
    const original = attrs.map((name) => dom.getAttribute(name))
    dom.setAttribute('aria-controls', `${id}-slash`)
    if (active) dom.setAttribute('aria-activedescendant', `${id}-${active}`)
    return () =>
      attrs.forEach((name, index) => {
        if (original[index] === null) dom.removeAttribute(name)
        else dom.setAttribute(name, original[index]!)
      })
  })

  function run(id: MarkdownToolId, target = capture(), range?: { from: number; to: number }) {
    if (!target || !allowed(id, target)) return false
    closeBlocks()
    closeSlash()
    if (['table', 'image', 'equation'].includes(id)) {
      const current = range ? commands.clearSlash(target, range) : target
      if (!current) return false
      const callback = host(id)
      const request = createMarkdownInsertRequest(
        () => props,
        current,
        () => disposed,
      )
      if (!callback || !request.isCurrent()) return false
      callback(request)
      return true
    }
    const result = commands.execute(id as MarkdownCommandId, target, {
      range,
      slash: id === 'add-below',
    })
    refresh()
    return result
  }
  function chooseSlash(id: MarkdownToolId, match: MarkdownSlashMatch) {
    if (!sameSlash(match, slash)) return
    run(id, match.target, match.range)
  }
  function slashKey(event: KeyboardEvent) {
    if (
      !slash ||
      isComposing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Escape') return closeSlash()
    if (event.key === 'Enter') {
      const item = activeResults.find((item) => item.id === active)
      if (item) chooseSlash(item.id, slash)
      return
    }
    const count = activeResults.length
    if (!count) return
    const index = activeResults.findIndex((item) => item.id === active)
    active = activeResults[(index + (event.key === 'ArrowDown' ? 1 : count - 1)) % count]!.id
    void tick().then(() =>
      panel
        ?.querySelector<HTMLElement>('[aria-selected="true"]')
        ?.scrollIntoView?.({ block: 'nearest' }),
    )
  }
  async function openBlocks(event: MouseEvent, target = capture()) {
    if (!target || !targetCurrent(target)) return
    if (blockTarget) return closeBlocks()
    closeSlash()
    launcher = event.currentTarget as HTMLElement
    blockAnchor = launcher.getBoundingClientRect()
    blockTarget = target
    await tick()
    if (blockTarget === target)
      blockPanel?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }
  function blockKey(event: KeyboardEvent) {
    if (isComposing(event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeBlocks(true)
      return
    }
    if (event.key === 'Tab') {
      closeBlocks(true)
      return
    }
    const buttons = [
      ...(blockPanel?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
    ]
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : event.key === 'ArrowDown'
            ? (index + 1) % buttons.length
            : event.key === 'ArrowUp'
              ? (index + buttons.length - 1) % buttons.length
              : -1
    if (next < 0) return
    event.preventDefault()
    buttons[next]?.focus()
  }
  function atPointer(event: MouseEvent | DragEvent) {
    const owner = props.editor
    if (!owner || owner.isDestroyed) return null
    const found = owner.view.posAtCoords({ left: event.clientX, top: event.clientY })
    return found ? commands.capture(found.inside >= 0 ? found.inside : found.pos) : null
  }
  function dragStart(event: DragEvent, target = hovered) {
    closeBlocks()
    dragTarget = target
    if (!dragTarget || !targetCurrent(dragTarget) || !event.dataTransfer) {
      event.preventDefault()
      dragTarget = null
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(ownDragType, id)
    const node = dragTarget.editor.view.nodeDOM(dragTarget.from)
    if (node instanceof HTMLElement) event.dataTransfer.setDragImage?.(node, 0, 0)
  }
  $effect(() => {
    const owner = props.editor
    if (!owner || owner.isDestroyed) return
    const dom = owner.view.dom,
      doc = dom.ownerDocument,
      view = doc.defaultView
    const change = () => refresh()
    const destroyed = () => {
      selected = null
      permitted = {}
      hovered = null
      styleTarget = null
      closeAll()
    }
    const hover = (event: MouseEvent) => {
      if (blockTarget || dragTarget) return
      const target = atPointer(event)
      if (target && targetCurrent(target)) {
        hovered = target
        positionGutter()
      } else hovered = null
    }
    const outside = (event: MouseEvent) => {
      if (wrap?.contains(event.target as Node)) return
      if (dom.contains(event.target as Node)) closeBlocks()
      else closeAll()
    }
    const geometry = (event?: Event) => {
      // the menus' own scrolling keeps them open
      if (event?.target instanceof Node && wrap?.contains(event.target)) return
      closeAll()
      positionGutter()
    }
    const over = (event: DragEvent) => {
      if (dragTarget && targetCurrent(dragTarget)) {
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      }
    }
    const drop = (event: DragEvent) => {
      const source = dragTarget
      dragTarget = null
      if (!source || event.dataTransfer?.getData(ownDragType) !== id || !targetCurrent(source))
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      let before = atPointer(event)
      if (before) {
        const node = owner.view.nodeDOM(before.from)
        if (node instanceof HTMLElement) {
          const rect = node.getBoundingClientRect()
          if (event.clientY > (rect.top + rect.bottom) / 2)
            before = before.to < owner.state.doc.content.size ? commands.capture(before.to) : null
        }
      } else if (event.clientY < dom.getBoundingClientRect().bottom) return
      commands.move(source, before)
      refresh()
    }
    const endDrag = () => {
      dragTarget = null
    }
    owner.on('transaction', change).on('update', change).on('destroy', destroyed)
    const offActive = subscribeSubEditorState(change)
    dom.addEventListener('keydown', slashKey, true)
    dom.addEventListener('mousemove', hover)
    dom.addEventListener('dragover', over, true)
    dom.addEventListener('drop', drop, true)
    doc.addEventListener('mousedown', outside, true)
    doc.addEventListener('scroll', geometry, true)
    doc.addEventListener('dragend', endDrag)
    view?.addEventListener('resize', geometry)
    view?.addEventListener('blur', closeAll)
    untrack(() => {
      closeAll()
      hovered = null
      refresh(false)
    })
    return () => {
      owner.off('transaction', change).off('update', change).off('destroy', destroyed)
      offActive()
      dom.removeEventListener('keydown', slashKey, true)
      dom.removeEventListener('mousemove', hover)
      dom.removeEventListener('dragover', over, true)
      dom.removeEventListener('drop', drop, true)
      doc.removeEventListener('mousedown', outside, true)
      doc.removeEventListener('scroll', geometry, true)
      doc.removeEventListener('dragend', endDrag)
      view?.removeEventListener('resize', geometry)
      view?.removeEventListener('blur', closeAll)
    }
  })
  onDestroy(() => {
    disposed = true
    commands.dispose()
  })
</script>

<div class="markdown-tools" dir={rtl ? 'rtl' : 'ltr'} bind:this={wrap}>
  <div class="markdown-toolbar" data-md-toolbar role="group" aria-label={t('appMdBlockStyle')}>
    <LazySelect
      action
      data-md-style=""
      label={t('appMdBlockStyle')}
      disabled={!permitted['text']}
      value={shownStyle}
      options={markdownStyles.map((item) => ({
        value: item.id,
        label: markdownLabel(props.lang, item),
        disabled: !permitted[item.id],
      }))}
      onfocus={() => {
        styleTarget = capture()
      }}
      onpointerdown={() => {
        styleTarget = capture()
      }}
      onchange={(event) => {
        // as the native select did, picking the style shown runs nothing
        if (event.currentTarget.value === shownStyle) return
        run(event.currentTarget.value as MarkdownToolId, styleTarget ?? capture())
        styleTarget = null
      }}
    />
    {#each markdownInline as item (item.id)}
      <button
        type="button"
        data-md-command={item.id}
        data-command={`md.${item.id}`}
        disabled={!permitted[item.id]}
        aria-pressed={item.id === 'inline-code'
          ? (selected?.inlineCode ?? false)
          : item.id === 'task-toggle'
            ? selected?.checked === true
            : item.id === 'divider'
              ? undefined
              : selected?.kind === item.id}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => run(item.id)}>{markdownLabel(props.lang, item)}</button
      >
    {/each}
    <button
      type="button"
      data-md-actions
      draggable="true"
      aria-label={t('appMdBlockActions')}
      title={t('appMdBlockActions')}
      aria-haspopup="menu"
      aria-expanded={!!blockTarget}
      disabled={!permitted['add-below']}
      ondragstart={(event) => dragStart(event, capture())}
      onclick={(event) => openBlocks(event)}>⋮⋮</button
    >
  </div>
  {#if hovered && selected}
    <div
      class="markdown-gutter"
      data-md-grip
      style:left={`${gutter.left}px`}
      style:top={`${gutter.top}px`}
    >
      <button
        type="button"
        aria-label={t('appMdAddBelow')}
        title={t('appMdAddBelow')}
        data-command="md.gutter-add-below"
        onmousedown={(event) => event.preventDefault()}
        onclick={() => run('add-below', hovered)}>+</button
      >
      <button
        type="button"
        draggable="true"
        data-md-drag
        data-command="md.drag-block"
        aria-label={t('appMdBlockActions')}
        title={t('appMdBlockActions')}
        aria-haspopup="menu"
        aria-expanded={!!blockTarget}
        ondragstart={dragStart}
        onclick={(event) => openBlocks(event, hovered)}>⋮⋮</button
      >
    </div>
  {/if}
  {#if slash}
    {@const match = slash}
    <div
      class="markdown-popup"
      data-md-slash
      id={`${id}-slash`}
      role="listbox"
      aria-label={t('appMdSlashMenu')}
      bind:this={panel}
      style:left={`${popup.left}px`}
      style:top={`${popup.top}px`}
    >
      {#each results as item (item.id)}
        <button
          type="button"
          role="option"
          id={`${id}-${item.id}`}
          data-command="md.key-slash-enter"
          data-value={item.id}
          aria-selected={active === item.id}
          disabled={!permitted[item.id]}
          tabindex="-1"
          onmousedown={(event) => event.preventDefault()}
          onmouseenter={() => {
            if (permitted[item.id]) active = item.id
          }}
          onclick={() => chooseSlash(item.id, match)}>{markdownLabel(props.lang, item)}</button
        >
      {:else}<div role="status">{t('appMdNoResults')}</div>{/each}
    </div>
  {/if}
  {#if blockTarget}
    {@const target = blockTarget}
    <div
      class="markdown-popup"
      data-md-block-menu
      role="menu"
      aria-label={t('appMdBlockActions')}
      tabindex="-1"
      bind:this={blockPanel}
      onkeydown={blockKey}
      style:left={`${popup.left}px`}
      style:top={`${popup.top}px`}
    >
      {#each markdownBlocks as item (item.id)}<button
          type="button"
          role="menuitem"
          data-md-command={item.id}
          data-command={`md.${item.id}`}
          disabled={!allowed(item.id, target)}
          onclick={() => run(item.id, target)}>{markdownLabel(props.lang, item)}</button
        >{/each}
    </div>
  {/if}
</div>

<style>
  .markdown-tools {
    color: var(--text);
    font: var(--text-md) var(--font-ui);
    min-width: 0;
  }
  .markdown-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-3);
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }
  button {
    font: inherit;
    color: inherit;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    min-height: var(--control-height);
    padding: var(--space-1) var(--space-2);
    max-width: 100%;
  }
  button:enabled:hover,
  button[aria-pressed='true'],
  button[aria-selected='true'] {
    background: var(--active-bg);
  }
  button:disabled {
    color: var(--text-muted);
  }
  .markdown-gutter {
    position: fixed;
    z-index: 20;
    display: flex;
    gap: 2px;
  }
  .markdown-gutter button {
    width: 28px;
    padding: 0;
  }
  .markdown-gutter [draggable] {
    cursor: grab;
  }
  .markdown-popup {
    position: fixed;
    z-index: 130;
    display: flex;
    flex-direction: column;
    width: max-content;
    min-width: min(200px, calc(100vw - 16px));
    max-width: min(320px, calc(100vw - 16px));
    max-height: min(360px, calc(100dvh - 16px));
    overflow: auto;
    padding: var(--space-1);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-menu);
  }
  .markdown-popup button {
    text-align: start;
    border-color: transparent;
    white-space: normal;
  }
  .markdown-popup [role='status'] {
    padding: var(--space-3);
  }
</style>
