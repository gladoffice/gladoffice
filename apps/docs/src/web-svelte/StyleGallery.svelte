<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trackWritable } from './editor-writable.svelte'
  import { tick } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocDefaults, StyleInfo, StyleUpsert } from '@gladoffice/docx-engine'
  import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import type { RibbonFormatState } from '../renderer/components/ribbon-format-state'
  import {
    activeStyleKey,
    collectUsedStyleIds,
    quickStyleEntries,
    styleKeyOf,
    styleLabel,
    type StyleMap,
  } from '../renderer/style-gallery'
  import { applyGalleryStyle } from '../renderer/style-actions'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'
  import StylePreview from './StylePreview.svelte'
  import { docsDialogs } from './docs-dialogs'

  const NO_STYLES: StyleMap = new Map()
  const NO_PENDING: Readonly<Record<string, StyleUpsert>> = {}
  import Icon from './ClipboardIcon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'

  let {
    editor,
    styles,
    docDefaults,
    fs,
    canEdit,
    hasDoc,
    lang,
    open,
    onOpen,
    showStylesPane,
    commands,
    onUpsertStyle,
    pendingStyles = NO_PENDING,
    onAlert,
  }: {
    editor: Editor
    styles?: StyleMap
    docDefaults?: DocDefaults
    fs: RibbonFormatState
    canEdit: boolean
    hasDoc: boolean
    lang: Lang
    open: boolean
    onOpen(open: boolean): void
    showStylesPane?: boolean
    commands: DocsCommandRegistry
    onUpsertStyle?: (up: StyleUpsert) => string | null
    pendingStyles?: Readonly<Record<string, StyleUpsert>>
    onAlert?: (message: string) => void
  } = $props()
  const StyleMenu = $derived(docsDialogs.styleMenu.component)
  let styleMenu = $state<ReturnType<NonNullable<typeof StyleMenu>>>()
  const map = $derived(styles ?? NO_STYLES)
  const used = $derived(collectUsedStyleIds(fs.doc, map))
  const entries = $derived(quickStyleEntries(map, used))
  // a string, so a new format state with the same cards does not re-measure the ribbon
  // (about 2 s of a 38-page PDF export; docs/spec/docs-pdf-export.md)
  const entryKeys = $derived(entries.map(styleKeyOf).join('\n'))
  const active = $derived(activeStyleKey(fs, styles))
  const target = $derived(fs.sub ?? editor)
  const t: TFunc = (key, values) => translate(lang, key, values)
  let gallery = $state<HTMLDivElement>()
  let trigger = $state<HTMLButtonElement>()
  let overflow = $state(false)
  let clippedKeys = $state<ReadonlySet<string>>(new Set())
  const writable = trackWritable(
    () => editor,
    () => target,
  )
  const editable = $derived(canEdit && writable.current)
  $effect(() => {
    // Remeasure when translated labels, the card set or the expander change width.
    void entryKeys
    void lang
    void overflow
    const element = gallery
    if (!element) return
    const check = () => {
      element.style.maxWidth = ''
      const cards = Array.from(element.children) as HTMLButtonElement[]
      const firstRow = cards.filter((card) => card.offsetTop === cards[0]?.offsetTop)
      const clipped = cards.filter((card) => !firstRow.includes(card))
      const focused = element.ownerDocument.activeElement
      const moveFocus =
        clipped.some((card) => card === focused) ||
        (focused === trigger && firstRow.length === cards.length)
      overflow = firstRow.length < cards.length
      clippedKeys = new Set(clipped.map((card) => card.dataset.styleKey!))
      if (overflow && firstRow.length) {
        const left = Math.min(...firstRow.map((card) => card.offsetLeft))
        const right = Math.max(...firstRow.map((card) => card.offsetLeft + card.offsetWidth))
        element.style.maxWidth = `${right - left}px`
      }
      if (moveFocus)
        void tick().then(() => {
          if (!element.isConnected) return
          const current = element.ownerDocument.activeElement
          if (current === focused || current === element.ownerDocument.body) focusLauncher()
        })
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(element.parentElement ?? element)
    observer.observe(element)
    // Density and preview changes can resize cards while the group width stays fixed.
    for (const card of element.children) observer.observe(card)
    return () => observer.disconnect()
  })
  function focusLauncher() {
    const destination =
      trigger ??
      gallery?.querySelector<HTMLButtonElement>(
        '.style-card:not(:disabled):not([aria-hidden="true"])',
      ) ??
      gallery?.parentElement?.querySelector<HTMLButtonElement>('.rb-styles-pane:not(:disabled)')
    destination?.focus()
  }
  $effect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      // a style menu opened from the expanded gallery closes first
      if (styleMenu?.isOpen()) return
      if (event.key === 'Escape' && !event.defaultPrevented && !isComposing(event)) {
        event.preventDefault()
        onOpen(false)
        focusLauncher()
      }
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  })
  function apply(info: StyleInfo, inMenu: boolean) {
    if (!canEdit) return
    applyGalleryStyle(editor, fs.sub, info, styles, fs.charStyleId, onUpsertStyle)
    if (inMenu) onOpen(false)
  }
</script>

{#snippet cards(inMenu: boolean)}
  {#each entries as info (styleKeyOf(info))}
    {@const key = styleKeyOf(info)}
    {@const isChar = info.type === 'character'}
    {@const label = styleLabel(info, t)}
    {@const clipped = !inMenu && clippedKeys.has(key)}
    <button
      aria-pressed={active === key}
      class={`style-card${isChar ? ' style-card-char' : ''}${active === key ? ' active' : ''}`}
      disabled={clipped || !editable || (!isChar && !!fs.sub)}
      style:visibility={clipped ? 'hidden' : undefined}
      aria-hidden={clipped ? true : undefined}
      tabindex={clipped ? -1 : undefined}
      data-style-key={key}
      data-tip={label}
      title={label}
      data-style-id={info.styleId}
      onclick={() => apply(info, inMenu)}
      oncontextmenu={(event) => styleMenu?.contextMenu(event, info)}
      onkeydown={(event) => styleMenu?.keyDown(event, info)}
    >
      <StylePreview {info} defaults={docDefaults} label={isChar ? 'Aa' : t('ribbonStylePreview')} />
      <span class="style-card-label">{label}</span>
    </button>
  {/each}
{/snippet}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="ribbon-group-items rb-split-wrap style-gallery-wrap"
  onpointerdown={(event) => keepDocumentFocus(target, event)}
  onmousedown={(event) => keepDocumentFocus(target, event)}
>
  <div class="style-gallery" bind:this={gallery}>{@render cards(false)}</div>
  {#if overflow}
    <button
      class="style-gallery-more"
      data-command="home.more-styles"
      data-tip={t('ribbonMoreStyles')}
      aria-label={t('ribbonMoreStyles')}
      aria-expanded={open}
      bind:this={trigger}
      onclick={() => onOpen(!open)}
    >
      <Icon kind="caret" size={10} />
    </button>
  {/if}
  {#if open}<div data-rb-panel="" class="style-gallery-menu">{@render cards(true)}</div>{/if}
  <button
    class={`rb-big rb-styles-pane${showStylesPane ? ' active' : ''}`}
    disabled={!hasDoc}
    aria-pressed={!!showStylesPane}
    data-command="home.styles-pane"
    aria-label={t('ribbonStylesPane')}
    data-tip={t('ribbonStylesPaneTip')}
    onclick={() => void commands.execute('styles-pane')}
  >
    <span class="rb-big-icon"
      ><svg
        width="20"
        height="20"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        ><rect x="2" y="2.5" width="12" height="11" rx="1" /><path
          d="M 4 10.6 5.9 5.6 7.8 10.6 M 4.7 9 7.1 9"
        /><path d="M 9.6 6 12.2 6 M 9.6 8.2 12.2 8.2 M 9.6 10.4 12.2 10.4" /></svg
      ></span
    >
    <span>{t('ribbonStylesPane')}</span>
  </button>
</div>
<div class="ribbon-group-label">{t('ribbonGroupStyles')}</div>
{#if onUpsertStyle && docsDialogs.styleMenu.need(() => {}) && StyleMenu}
  <StyleMenu
    bind:this={styleMenu}
    {editor}
    styles={map}
    {fs}
    {canEdit}
    {editable}
    pending={pendingStyles}
    {lang}
    onUpsert={onUpsertStyle}
    onNotice={(message) => onAlert?.(message)}
  />
{/if}
