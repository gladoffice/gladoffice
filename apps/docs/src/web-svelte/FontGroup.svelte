<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { createCommandRegistry } from '@gladoffice/docs-core/commands'
  import {
    fontFamiliesFor,
    isEastAsianFontName,
    systemFamiliesBesidesCandidates,
  } from '@gladoffice/docs-core/font-list'
  import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
  import { applyCase, type CaseMode } from '@gladoffice/docs-core/editor/case-transform'
  import { HIGHLIGHT_CSS } from '@gladoffice/docs-core/editor/extensions'
  import { setInactiveSelectionShown } from '@gladoffice/docs-core/editor/inactive-selection'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { isSymbolFontFamily } from '../../../../packages/ui/src/symbol-fonts'
  import { homeCommandDefinitions } from '../renderer/home-commands'
  import { focusDocumentNow, keepDocumentFocus } from '../renderer/ribbon-focus'
  import { fontSizeLabel, fontSizeOptions, parseFontSize } from '../renderer/font-sizes'
  import { cachedSystemFontFamilies, loadSystemFontFamilies } from '../renderer/system-font-cache'
  import type { FontGroupProps } from './font-group-props'
  import Icon from './FontGroupIcon.svelte'
  import { restedPreviews } from './rested-previews.svelte'
  import ReviewIcon from './ReviewIcon.svelte'
  import RibbonColorPalette from './RibbonColorPalette.svelte'

  let props: FontGroupProps = $props()
  const t: TFunc = (key, params) => translate(props.lang, key, params)
  const highlights = [
    'yellow',
    'green',
    'cyan',
    'magenta',
    'blue',
    'red',
    'darkBlue',
    'darkCyan',
    'darkGreen',
    'darkMagenta',
    'darkRed',
    'darkYellow',
    'darkGray',
    'lightGray',
    'black',
  ]
  const cases: [CaseMode, StringKey][] = [
    ['sentence', 'ribbonCaseSentence'],
    ['lower', 'ribbonCaseLower'],
    ['upper', 'ribbonCaseUpper'],
    ['title', 'ribbonCaseTitle'],
    ['toggle', 'ribbonCaseToggle'],
  ]
  const widthCases: [CaseMode, StringKey][] = [
    ['halfWidth', 'ribbonCaseHalfWidth'],
    ['fullWidth', 'ribbonCaseFullWidth'],
  ]
  const menuNames = new Set(['fontFamily', 'fontSize', 'case', 'highlight', 'color'])
  const target = $derived(props.activeEditor ?? props.fs.sub ?? props.editor)
  let root: HTMLDivElement
  let fontInput: HTMLInputElement
  let fontDraft = $state<string | null>(null)
  let fontHighlight = $state<string | null>(null)
  let sizeDraft = $state<string | null>(null)
  let localDropdown = $state<string | null>(null)
  const menu = $derived(props.dropdown === undefined ? localDropdown : props.dropdown)
  let localColor = $state<string | null>('FF0000')
  let localHighlight = $state('yellow')
  const penColor = $derived(props.penColor === undefined ? localColor : props.penColor)
  const penHighlight = $derived(props.penHighlight ?? localHighlight)
  let systemFonts = $state.raw<readonly string[]>(cachedSystemFontFamilies())
  const commonFonts = $derived(fontFamiliesFor(props.lang))
  const fontItems = $derived([
    ...commonFonts.map((name) => ({ key: `b:${name}`, name, section: 'b' })),
    ...systemFamiliesBesidesCandidates(commonFonts, systemFonts).map((name) => ({
      key: `s:${name}`,
      name,
      section: 's',
    })),
  ])
  const previews = restedPreviews()
  let revision = $state(0)
  let disposed = false
  let fontRequest = 0
  let comboPress = false
  let comboTimer: ReturnType<typeof setTimeout> | undefined
  let inactiveTarget: Editor | null = null
  type Context = { owner: Editor; target: Editor; documentKey: unknown }
  let session = $state.raw<Context | null>(null)
  function capture(): Context {
    return { owner: props.editor, target, documentKey: props.documentKey }
  }
  function allowed() {
    return (
      !disposed &&
      props.hasDoc !== false &&
      props.canEdit !== false &&
      props.fs.editable &&
      !props.readOnly &&
      !props.editor.isDestroyed &&
      props.editor.isEditable &&
      !target.isDestroyed &&
      target.isEditable
    )
  }
  function valid(context: Context | null) {
    return (
      allowed() &&
      !!context &&
      context.owner === props.editor &&
      context.target === target &&
      context.documentKey === props.documentKey
    )
  }
  const writable = $derived.by(() => {
    void revision
    return allowed()
  })
  const commands = $derived(
    createCommandRegistry(
      homeCommandDefinitions({
        editor: props.editor,
        target: () => target,
        hasDocument: allowed,
        stylesVisible: () => false,
        marksVisible: () => false,
        showMarks: () => {},
      }),
    ),
  )
  function setMenu(value: string | null) {
    if (props.setDropdown) props.setDropdown(() => value)
    else localDropdown = value
  }
  function hideInactive() {
    setInactiveSelectionShown(inactiveTarget, false)
    inactiveTarget = null
  }
  function resetFont() {
    fontDraft = null
    fontHighlight = null
  }
  function resetDrafts() {
    resetFont()
    sizeDraft = null
  }
  function closeMenu() {
    if (menu && menuNames.has(menu)) setMenu(null)
    session = null
    fontRequest++
  }
  function cancel() {
    resetDrafts()
    hideInactive()
    closeMenu()
  }
  function returnFocus() {
    if (allowed()) focusDocumentNow(target)
  }
  function begin() {
    if (!allowed()) return null
    if (session && !valid(session)) {
      cancel()
      return null
    }
    session ??= capture()
    return session
  }
  async function loadFonts() {
    const context = capture()
    const request = ++fontRequest
    const families = await loadSystemFontFamilies()
    if (request === fontRequest && valid(context) && menu === 'fontFamily') systemFonts = families
  }
  function openFontMenu() {
    if (!begin()) return
    if (menu !== 'fontFamily') {
      setMenu('fontFamily')
      void loadFonts()
    }
  }
  function toggleMenu(name: string) {
    if (!allowed()) return
    if (session && !valid(session)) cancel()
    if (menu === name) {
      setMenu(null)
      fontRequest++
      return
    }
    if (name !== 'fontFamily') resetFont()
    if (name !== 'fontSize') sizeDraft = null
    session = capture()
    setMenu(name)
    if (name === 'fontFamily') void loadFonts()
  }
  function textStyle(
    patch: Record<string, unknown>,
    context: Context | null = session ?? capture(),
  ) {
    if (!valid(context)) {
      cancel()
      return
    }
    // Merge only changed attributes so mixed selections retain unrelated per-run formatting.
    focusDocumentNow(target)
    target.chain().setMark('docTextStyle', patch).run()
    resetDrafts()
    hideInactive()
    closeMenu()
  }
  function setFont(name: string, context: Context | null) {
    textStyle(
      isEastAsianFontName(name)
        ? { font: name, fontAscii: name, eastAsiaFont: name, eaSlotEmpty: false }
        : { fontAscii: name },
      context,
    )
  }
  async function fontTyped(event: Event) {
    if (!begin()) return
    const input = event.currentTarget as HTMLInputElement
    const typed = input.value
    const prefix = typed.trim().toLowerCase()
    const match = prefix
      ? fontItems.find((item) => item.name.toLowerCase().startsWith(prefix))
      : undefined
    const native = event as InputEvent
    const complete =
      match &&
      native.inputType === 'insertText' &&
      !native.isComposing &&
      match.name.length > typed.length &&
      input.selectionStart === typed.length
    fontDraft = complete ? match.name : typed
    fontHighlight = match?.key ?? null
    openFontMenu()
    if (complete) {
      const context = session
      input.value = match.name
      input.setSelectionRange(typed.length, match.name.length)
      await tick()
      if (valid(context) && fontDraft === match.name && document.activeElement === input)
        input.setSelectionRange(typed.length, match.name.length)
    }
  }
  function fontKey(event: KeyboardEvent) {
    if (event.isComposing || !begin()) return
    if (event.key === 'Enter') {
      event.preventDefault()
      const selected =
        menu === 'fontFamily' ? fontItems.find((item) => item.key === fontHighlight) : undefined
      const name = (selected?.name ?? fontInput.value).trim()
      const context = session
      resetFont()
      if (name && name !== props.fs.fontFamily) setFont(name, context)
      else {
        closeMenu()
        hideInactive()
        returnFocus()
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      returnFocus()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openFontMenu()
      let index = fontItems.findIndex((item) => item.key === fontHighlight)
      if (index < 0) index = fontItems.findIndex((item) => item.name === props.fs.fontFamily)
      index =
        event.key === 'ArrowDown'
          ? Math.min(index + 1, fontItems.length - 1)
          : Math.max(index - 1, 0)
      const item = fontItems[index]
      if (item) {
        fontHighlight = item.key
        fontDraft = item.name
      }
    }
  }
  function commitSize(text: string) {
    const context = begin()
    const pt = parseFontSize(text, props.lang)
    sizeDraft = null
    if (pt !== null) textStyle({ sizeHalfPoints: Math.round(pt * 2) }, context)
    else {
      closeMenu()
      hideInactive()
      returnFocus()
    }
  }
  function sizeKey(event: KeyboardEvent) {
    if (event.isComposing || !allowed()) return
    if (event.key === 'Enter') {
      event.preventDefault()
      commitSize((event.currentTarget as HTMLInputElement).value)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      returnFocus()
    }
  }
  function comboFocus(event: FocusEvent) {
    if (!begin()) return
    ;(event.currentTarget as HTMLInputElement).select()
    hideInactive()
    inactiveTarget = target
    setInactiveSelectionShown(target, true)
  }
  function comboBlur(kind: 'fontFamily' | 'fontSize') {
    hideInactive()
    if (kind === 'fontFamily') resetFont()
    else sizeDraft = null
    if (!comboPress && menu === kind) closeMenu()
  }
  function markComboPress() {
    comboPress = true
    clearTimeout(comboTimer)
    comboTimer = setTimeout(() => {
      comboPress = false
    }, 0)
  }
  function execute(id: string) {
    if (!allowed()) return
    void commands.execute(id)
    cancel()
  }
  function changeCase(mode: CaseMode, context: Context | null) {
    if (valid(context)) applyCase(target, mode)
    cancel()
  }
  function step(direction: 1 | -1) {
    if (!allowed()) return
    cancel()
    props.stepFontSize(direction)
  }
  function chooseColor(color: string | null, context: Context | null) {
    if (!valid(context)) {
      cancel()
      return
    }
    localColor = color
    props.onPenColorChange?.(color)
    textStyle({ color }, context)
  }
  function chooseHighlight(highlight: string, context: Context | null) {
    if (!valid(context)) {
      cancel()
      return
    }
    localHighlight = highlight
    props.onPenHighlightChange?.(highlight)
    textStyle({ highlight }, context)
  }
  $effect(() => {
    const editors = new Set([props.editor, target])
    const refresh = () => revision++
    for (const editor of editors)
      editor.on('transaction', refresh).on('update', refresh).on('destroy', refresh)
    return () => {
      for (const editor of editors)
        editor.off('transaction', refresh).off('update', refresh).off('destroy', refresh)
    }
  })
  $effect(() => {
    const owner = props.editor,
      active = target,
      key = props.documentKey,
      enabled = writable
    untrack(() => {
      if (
        !enabled ||
        (session &&
          (session.owner !== owner || session.target !== active || session.documentKey !== key))
      )
        cancel()
    })
  })
  $effect(() => {
    const highlighted = fontHighlight
    if (menu === 'fontFamily' && highlighted) {
      const item = [...root.querySelectorAll<HTMLElement>('[data-font-key]')].find(
        (element) => element.dataset.fontKey === highlighted,
      )
      item?.scrollIntoView?.({ block: 'nearest' })
    }
  })
  onMount(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) cancel()
    }
    const blur = () => cancel()
    const doc = root.ownerDocument
    doc.addEventListener('pointerdown', outside)
    doc.defaultView?.addEventListener('blur', blur)
    return () => {
      doc.removeEventListener('pointerdown', outside)
      doc.defaultView?.removeEventListener('blur', blur)
    }
  })
  onDestroy(() => {
    disposed = true
    fontRequest++
    clearTimeout(comboTimer)
    hideInactive()
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={root}
  class="ribbon-group"
  data-font-group=""
  onmousedown={(event) => keepDocumentFocus(target, event)}
  onkeydown={(event) => {
    if (!event.isComposing && event.key === 'Escape' && menu && menuNames.has(menu)) {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      returnFocus()
    }
  }}
>
  <div class="ribbon-group-items rb-font-group">
    <div class="rb-row">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="rb-split-wrap" onpointerdown={markComboPress}>
        <input
          bind:this={fontInput}
          class="rb-select rb-font-family"
          disabled={!writable}
          value={fontDraft ?? props.fs.fontFamily}
          aria-label={t('ribbonFontFamilyTip')}
          data-tip={t('ribbonFontFamilyTip')}
          aria-autocomplete="both"
          oninput={fontTyped}
          onkeydown={fontKey}
          onfocus={comboFocus}
          onblur={() => comboBlur('fontFamily')}
        />
        <button
          type="button"
          class="rb-caret rb-combo-caret"
          disabled={!writable}
          data-tip={t('ribbonFontFamilyTip')}
          aria-label={t('ribbonFontFamilyTip')}
          aria-expanded={menu === 'fontFamily'}
          onclick={() => toggleMenu('fontFamily')}><ReviewIcon kind="Caret" size={10} /></button
        >
        {#if menu === 'fontFamily' && writable}
          {@const context = session}
          <div data-rb-panel="" class="spacing-menu rb-font-family-menu" {@attach previews.list}>
            {#each ['b', 's'] as section}
              {@const items = fontItems.filter((item) => item.section === section)}
              {#if items.length}<div>
                  <div class="rb-menu-group-label">
                    {t(section === 'b' ? 'ribbonFontsCommon' : 'ribbonFontsSystem')}
                  </div>
                  {#each items as item (item.key)}<button
                      aria-pressed={item.name === props.fs.fontFamily}
                      type="button"
                      data-font-key={item.key}
                      {@attach previews.row(item.key)}
                      class:active={item.name === props.fs.fontFamily}
                      class:kbd-focus={item.key === fontHighlight}
                      style:font-family={previews.shows(item.key) && !isSymbolFontFamily(item.name)
                        ? cssFontFamily(item.name)
                        : undefined}
                      onclick={() => setFont(item.name, context)}>{item.name}</button
                    >{/each}
                </div>{/if}
            {/each}
          </div>
        {/if}
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="rb-split-wrap" onpointerdown={markComboPress}>
        <input
          class="rb-select rb-font-size"
          type="text"
          inputmode="decimal"
          disabled={!writable}
          value={sizeDraft ??
            (props.fs.fontSizeMixed ? '' : fontSizeLabel(props.fs.fontSizePt, props.lang))}
          aria-label={t('ribbonFontSizeTip')}
          data-tip={t('ribbonFontSizeTip')}
          oninput={(event) => {
            if (begin()) sizeDraft = event.currentTarget.value
          }}
          onkeydown={sizeKey}
          onfocus={comboFocus}
          onblur={() => comboBlur('fontSize')}
        />
        <button
          type="button"
          class="rb-caret rb-combo-caret"
          disabled={!writable}
          data-tip={t('ribbonFontSizeTip')}
          aria-label={t('ribbonFontSizeTip')}
          aria-expanded={menu === 'fontSize'}
          onclick={() => toggleMenu('fontSize')}><ReviewIcon kind="Caret" size={10} /></button
        >
        {#if menu === 'fontSize' && writable}
          {@const context = session}
          <div data-rb-panel="" class="spacing-menu rb-font-size-menu">
            {#each fontSizeOptions(props.lang) as option (option.name)}<button
                aria-pressed={!props.fs.fontSizeMixed &&
                  Math.round(option.pt * 2) === Math.round(props.fs.fontSizePt * 2)}
                type="button"
                class:active={!props.fs.fontSizeMixed &&
                  Math.round(option.pt * 2) === Math.round(props.fs.fontSizePt * 2)}
                onclick={() => textStyle({ sizeHalfPoints: Math.round(option.pt * 2) }, context)}
                >{option.name}</button
              >{/each}
          </div>
        {/if}
      </div>
      <button
        type="button"
        class="rb-icon"
        disabled={!writable}
        aria-label={t('ribbonGrowFont')}
        data-tip={t('ribbonGrowFont')}
        onclick={() => step(1)}><Icon name="grow" /></button
      >
      <button
        type="button"
        class="rb-icon"
        disabled={!writable}
        aria-label={t('ribbonShrinkFont')}
        data-tip={t('ribbonShrinkFont')}
        onclick={() => step(-1)}><Icon name="shrink" /></button
      >
      <span class="rb-mini-sep"></span>
      <div class="rb-split-wrap">
        <button
          type="button"
          class="rb-icon"
          disabled={!writable}
          aria-label={t('ribbonChangeCase')}
          data-tip={t('ribbonChangeCase')}
          aria-expanded={menu === 'case'}
          onclick={() => toggleMenu('case')}
          ><Icon name="case" /><span class="rb-caret-inline"
            ><ReviewIcon kind="Caret" size={10} /></span
          ></button
        >
        {#if menu === 'case' && writable}
          {@const context = session}
          <div data-rb-panel="" class="spacing-menu case-menu">
            {#each [...cases, ...(['zh', 'zh-TW', 'ja'].includes(props.lang) ? widthCases : [])] as [mode, label]}<button
                type="button"
                onclick={() => changeCase(mode, context)}>{t(label)}</button
              >{/each}
          </div>
        {/if}
      </div>
      <button
        type="button"
        class="rb-icon"
        disabled={!writable}
        aria-label={t('ribbonClearFormatting')}
        data-tip={t('ribbonClearFormatting')}
        onclick={() => execute('clear-formatting')}><Icon name="clear" /></button
      >
    </div>
    <div class="rb-row">
      {#each [['bold', 'ribbonBoldTip'], ['italic', 'ribbonItalicTip'], ['underline', 'ribbonUnderlineTip'], ['strike', 'ribbonStrikethrough']] as [mark, label]}
        <button
          type="button"
          class="rb-icon"
          class:active={props.fs[mark as 'bold' | 'italic' | 'underline' | 'strike']}
          disabled={!writable}
          aria-label={t(label as StringKey)}
          aria-pressed={props.fs[mark as 'bold' | 'italic' | 'underline' | 'strike']}
          data-tip={t(label as StringKey)}
          onclick={() => execute(mark)}
          >{#if mark === 'bold'}<b>B</b>{:else if mark === 'italic'}<i>I</i
            >{:else if mark === 'underline'}<u>U</u>{:else}<s>ab</s>{/if}</button
        >
      {/each}
      {#each ['subscript', 'superscript'] as kind}
        {@const label = kind === 'subscript' ? 'ribbonSubscript' : 'ribbonSuperscript'}
        <button
          type="button"
          class="rb-icon"
          class:active={props.fs.vertAlign === kind}
          disabled={!writable}
          aria-label={t(label)}
          aria-pressed={props.fs.vertAlign === kind}
          data-tip={t(label)}
          onclick={() => execute(kind)}><Icon name={kind as 'subscript' | 'superscript'} /></button
        >
      {/each}
      <span class="rb-mini-sep"></span>
      <div class="rb-split-wrap">
        <button
          aria-pressed={!!props.fs.highlight}
          type="button"
          class="rb-icon rb-color-btn"
          class:active={!!props.fs.highlight}
          disabled={!writable}
          aria-label={t('ribbonTextHighlightColor')}
          data-tip={t('ribbonTextHighlightColor')}
          onclick={() =>
            textStyle({ highlight: props.fs.highlight === penHighlight ? null : penHighlight })}
          ><span class="rb-color-glyph rb-color-glyph-svg"
            ><Icon name="highlight" /><span
              class="rb-color-bar"
              style:background={HIGHLIGHT_CSS[penHighlight]}
            ></span></span
          ></button
        >
        <button
          type="button"
          class="rb-caret rb-color-caret"
          class:active={menu === 'highlight'}
          disabled={!writable}
          aria-label={t('ribbonHighlightColors')}
          aria-expanded={menu === 'highlight'}
          onclick={() => toggleMenu('highlight')}><ReviewIcon kind="Caret" size={10} /></button
        >
        {#if menu === 'highlight' && writable}
          {@const context = session}
          <div
            data-rb-panel=""
            class="color-palette color-palette-highlight color-palette-highlight-word"
          >
            <div class="color-section-title color-highlight-title">
              {t('ribbonHighlightColors')}
            </div>
            <div class="color-highlight-grid">
              {#each highlights as highlight}<button
                  aria-pressed={props.fs.highlight === highlight}
                  type="button"
                  class="color-swatch color-highlight-swatch"
                  class:selected={props.fs.highlight === highlight}
                  data-tip={highlight}
                  aria-label={highlight}
                  style:background={HIGHLIGHT_CSS[highlight]}
                  onclick={() => chooseHighlight(highlight, context)}
                ></button>{/each}
            </div>
            <button
              aria-pressed={!props.fs.highlight}
              type="button"
              class="color-none color-highlight-none"
              class:selected={!props.fs.highlight}
              onclick={() => textStyle({ highlight: null }, context)}>{t('ribbonNoColor')}</button
            >
          </div>
        {/if}
      </div>
      <div class="rb-split-wrap">
        <button
          type="button"
          class="rb-icon rb-color-btn"
          disabled={!writable}
          aria-label={t('ribbonFontColor')}
          data-tip={t('ribbonFontColor')}
          onclick={() => textStyle({ color: penColor })}
          ><span class="rb-color-glyph rb-color-glyph-svg"
            ><Icon name="color" /><span
              class="rb-color-bar"
              style:background={`#${penColor ?? '000000'}`}
            ></span></span
          ></button
        >
        <button
          type="button"
          class="rb-caret rb-color-caret"
          class:active={menu === 'color'}
          disabled={!writable}
          aria-label={t('ribbonFontColor')}
          aria-expanded={menu === 'color'}
          onclick={() => toggleMenu('color')}><ReviewIcon kind="Caret" size={10} /></button
        >
        {#if menu === 'color' && writable}
          {@const context = session}
          <RibbonColorPalette
            current={props.fs.textColor}
            noneLabel={t('ribbonAutomatic')}
            lang={props.lang}
            canEdit={writable}
            onPick={(color) => chooseColor(color, context)}
          />
        {/if}
      </div>
    </div>
  </div>
</div>
