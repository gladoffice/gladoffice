<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { isComposing } from '@gladoffice/ui/composing'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { flushSync, onDestroy, onMount, tick, untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte'
  import { createCommandRegistry } from '@gladoffice/docs-core/commands'
  import { applyCase, type CaseMode } from '@gladoffice/docs-core/editor/case-transform'
  import { HIGHLIGHT_CSS } from '@gladoffice/docs-core/editor/extensions'
  import { setInactiveSelectionShown } from '@gladoffice/docs-core/editor/inactive-selection'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { homeCommandDefinitions } from '../renderer/home-commands'
  import { closeMenuOnEscape, focusDocumentNow, keepDocumentFocus } from '../renderer/ribbon-focus'
  import { docsDialogs } from './docs-dialogs'
  import { fontSizeOptions, parseFontSize } from '../renderer/font-sizes'
  import {
    documentFonts,
    fontCandidates,
    isEastAsianChoice,
    loadGladOfficeFonts,
    gladofficeFontLoads,
    pickerTranslator,
  } from '../renderer/gladoffice-fonts'
  import type { FontGroupProps } from './font-group-props'
  import Icon from './FontGroupIcon.svelte'
  import ReviewIcon from './ReviewIcon.svelte'
  import RibbonColorPalette from './RibbonColorPalette.svelte'

  let props: FontGroupProps = $props()
  const t: TFunc = (key, params) => translate(props.lang, key, params)
  const UnitBox = $derived(docsDialogs.unitBox.component)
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
  let picker = $state<FontPicker>()
  let fontDraft = $state<string | null>(null)
  /** the typed text the menu is filtered by */
  let fontQuery = $state('')
  /** the family highlighted in the menu */
  let fontHighlight = $state<string | null>(null)
  let sizeDraft = $state<string | null>(null)
  const menu = $derived(props.dropdown)
  const penColor = $derived(props.penColor)
  const penHighlight = $derived(props.penHighlight)
  /** the document's fonts, read when the font menu opens */
  let docFonts = $state.raw<string[]>([])
  const pickerT = $derived(pickerTranslator(t))
  let revision = $state(0)
  let disposed = false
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
    props.setDropdown(() => value)
  }
  function hideInactive() {
    setInactiveSelectionShown(inactiveTarget, false)
    inactiveTarget = null
  }
  function resetFont() {
    fontDraft = null
    fontQuery = ''
    fontHighlight = null
  }
  function resetDrafts() {
    resetFont()
    sizeDraft = null
  }
  function closeMenu() {
    if (menu && menuNames.has(menu)) setMenu(null)
    session = null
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
  function openFontMenu() {
    if (!begin()) return
    if (menu !== 'fontFamily') {
      docFonts = documentFonts(props.editor)
      setMenu('fontFamily')
    }
  }
  function toggleMenu(name: string) {
    if (!allowed()) return
    if (session && !valid(session)) cancel()
    if (menu === name) {
      setMenu(null)
      return
    }
    if (name !== 'fontFamily') resetFont()
    if (name !== 'fontSize') sizeDraft = null
    session = capture()
    if (name === 'fontFamily') {
      // the caret shows the whole list
      fontQuery = ''
      docFonts = documentFonts(props.editor)
    }
    setMenu(name)
  }
  function textStyle(
    patch: Record<string, unknown>,
    context: Context | null = session ?? capture(),
  ): boolean {
    if (!valid(context)) {
      cancel()
      return false
    }
    // Merge only changed attributes so mixed selections retain unrelated per-run formatting.
    focusDocumentNow(target)
    target.chain().setMark('docTextStyle', patch).run()
    resetDrafts()
    hideInactive()
    closeMenu()
    return true
  }
  function setFont(name: string, context: Context | null) {
    const applied = textStyle(
      isEastAsianChoice(name)
        ? { font: name, fontAscii: name, eastAsiaFont: name, eaSlotEmpty: false }
        : { fontAscii: name },
      context,
    )
    // after the mark: its chain is resolved before a GladOffice font's faces are declared
    if (applied) loadGladOfficeFonts([name])
  }
  async function fontTyped(event: Event) {
    if (!begin()) return
    const input = event.currentTarget as HTMLInputElement
    const typed = input.value
    const prefix = typed.trim().toLowerCase()
    openFontMenu()
    const match = prefix
      ? fontCandidates(props.lang, docFonts).find((name) => name.toLowerCase().startsWith(prefix))
      : undefined
    const native = event as InputEvent
    const complete =
      match &&
      native.inputType === 'insertText' &&
      !isComposing(native) &&
      match.length > typed.length &&
      input.selectionStart === typed.length
    fontDraft = complete ? match : typed
    fontQuery = isComposing(native) ? fontQuery : typed.trim()
    fontHighlight = match ?? null
    if (complete) {
      const context = session
      input.value = match
      input.setSelectionRange(typed.length, match.length)
      await tick()
      if (valid(context) && fontDraft === match && document.activeElement === input)
        input.setSelectionRange(typed.length, match.length)
    }
  }
  function fontKey(event: KeyboardEvent) {
    if (isComposing(event) || !begin()) return
    if (event.key === 'Enter') {
      event.preventDefault()
      const name = fontInput.value.trim()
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
      // the menu mounts now so the step reads its list; nothing highlighted starts at the top
      flushSync()
      const next = picker?.step(fontHighlight, event.key === 'ArrowDown' ? 1 : -1)
      if (next) {
        fontHighlight = next
        fontDraft = next
      }
    }
  }
  function commitSize(text: string, waited = false) {
    const context = begin()
    const parser = docsDialogs.unitParser
    const pt = parseFontSize(text, props.lang, parser.component)
    if (pt === null && /\p{N}/u.test(text) && !parser.component && !waited) {
      // `16px` before the parser is there waits in the field; leaving the field drops it
      sizeDraft = text
      const { doc, selection } = target.state
      const again = () => {
        const now = target.state
        if (sizeDraft !== text || !valid(context)) return
        if (now.doc === doc && now.selection.eq(selection)) commitSize(text, true)
        else sizeDraft = null
      }
      parser.load().then(again, again)
      return
    }
    sizeDraft = null
    if (pt !== null) textStyle({ sizeHalfPoints: Math.round(pt * 2) }, context)
    else {
      closeMenu()
      hideInactive()
      returnFocus()
    }
  }
  function sizeKey(event: KeyboardEvent) {
    if (isComposing(event) || !allowed()) return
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
    if (kind === 'fontFamily') {
      // a press on the menu keeps its list as it is under the pointer
      const query = fontQuery
      resetFont()
      if (comboPress) fontQuery = query
    } else sizeDraft = null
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
    if (valid(context)) applyCase(target, mode, props.editor)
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
    props.onPenColorChange(color)
    textStyle({ color }, context)
  }
  function chooseHighlight(highlight: string, context: Context | null) {
    if (!valid(context)) {
      cancel()
      return
    }
    props.onPenHighlightChange(highlight)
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
  onMount(() =>
    onPressOutside(
      () => root,
      () => cancel(),
      {
        capture: false,
        blur: true,
        doc: root.ownerDocument,
      },
    ),
  )
  onDestroy(() => {
    disposed = true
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
  onkeydown={(event) =>
    closeMenuOnEscape(event, !!menu && menuNames.has(menu), () => {
      cancel()
      returnFocus()
    })}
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
          data-command="home.fontFamily"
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
          <div data-rb-panel="" class="spacing-menu rb-font-family-menu">
            <FontPicker
              bind:this={picker}
              value={props.fs.fontFamily}
              searchBox={false}
              query={fontQuery}
              activeFamily={fontHighlight}
              t={pickerT}
              lang={props.lang}
              documentFamilies={docFonts}
              loads={gladofficeFontLoads}
              height={300}
              onPick={(family) => setFont(family, context)}
            />
          </div>
        {/if}
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="rb-split-wrap" onpointerdown={markComboPress}>
        {#snippet sizeField(unitId: string | undefined)}
          <input
            class="rb-select rb-font-size"
            type="text"
            inputmode="decimal"
            disabled={!writable}
            value={sizeDraft ?? (props.fs.fontSizeMixed ? '' : String(props.fs.fontSizePt))}
            aria-label={t('ribbonFontSizeTip')}
            aria-describedby={unitId}
            data-tip={t('ribbonFontSizeTip')}
            data-command="home.fontSize"
            oninput={(event) => {
              if (begin()) sizeDraft = event.currentTarget.value
            }}
            onkeydown={sizeKey}
            onfocus={(event) => {
              docsDialogs.unitParser.need(() => {})
              comboFocus(event)
            }}
            onblur={() => comboBlur('fontSize')}
          />
        {/snippet}
        <!-- the unit box comes just after the first paint, so it is not in Docs' first open -->
        {#if docsDialogs.unitBox.need() && UnitBox}<UnitBox unit="pt" children={sizeField} />
        {:else}{@render sizeField(undefined)}{/if}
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
        data-command="home.grow-font"
        data-tip={t('ribbonGrowFont')}
        onclick={() => step(1)}><Icon name="grow" /></button
      >
      <button
        type="button"
        class="rb-icon"
        disabled={!writable}
        aria-label={t('ribbonShrinkFont')}
        data-command="home.shrink-font"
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
          aria-haspopup="true"
          data-opens="home.case"
          data-command="home.change-case"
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
                data-command="home.case"
                data-value={mode}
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
        data-command="home.clear-formatting"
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
          data-command={`home.${mark}`}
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
          data-command={`home.${kind}`}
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
          data-command="home.text-highlight-color"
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
          aria-haspopup="true"
          data-command="home.highlight"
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
          data-command="home.font-color"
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
          data-command="home.color"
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
