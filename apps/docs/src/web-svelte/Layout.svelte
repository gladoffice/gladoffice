<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { writeLocalPref } from '@gladoffice/platform/local-pref'
  import type { Lang } from '@gladoffice/i18n'
  import type { SectionSettings, TextboxDisplay } from '@gladoffice/docx-engine'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { closeHistory } from '@tiptap/pm/history'
  import { runUiOps } from '@gladoffice/docs-core/ai/ops'
  import {
    insertPageBreak,
    insertColumnBreak,
    insertTextWrappingBreak,
  } from '@gladoffice/docs-core/editor/page-break'
  import { setFloatingWrap, shapeWrapOf } from '@gladoffice/docs-core/editor/floating-z-order'
  import { selectedPicture } from '@gladoffice/docs-core/editor/run-picture'
  import {
    MARGIN_PRESETS,
    PAPER_SIZES,
    paperSizeCaption,
    paperSizeKeyOf,
    readLastCustomMargins,
    LAST_CUSTOM_MARGINS_KEY,
    paragraphRanges,
    type LayoutTabProps,
  } from '../renderer/layout-ribbon-model'
  import { createPageRibbonState, type RibbonTarget } from '../renderer/page-ribbon-state.svelte'
  import { createLengthMeasurement } from '../renderer/length-measurement.svelte'
  import { activeParaAttrs } from '../renderer/style-actions'
  import { focusDocumentNow } from '../renderer/ribbon-focus'
  import { WRAP_OPTIONS } from '../renderer/wrap-options'
  import { marginsFitPage, type PageMargins } from '../renderer/page-setup'
  import Menu from './PageRibbonMenu.svelte'
  import LengthInput from './LengthInput.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { docsDialogs } from './docs-dialogs'

  let {
    editor,
    hasDoc,
    dropdown,
    setDropdown,
    section,
    onSection,
    activeSection,
    onInsertSectionBreak,
    onPaperSizeAll,
    mirrorMargins,
    onMirrorMargins,
    lang,
  }: LayoutTabProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const measure = createLengthMeasurement()
  // the page setup dialogs load when they first open (docs-dialogs.ts)
  const MarginDialog = $derived(docsDialogs.margins.component)
  const PaperSizeDialog = $derived(docsDialogs.paperSize.component)
  const ribbon = createPageRibbonState(
    () => editor,
    () => hasDoc,
  )
  const enabled = $derived(ribbon.editable && !!section)
  type Scope = { target: RibbonTarget; section: SectionSettings | null; index: number | null }
  let menuScope = $state.raw<(Scope & { name: string }) | null>(null)
  let dialog = $state.raw<(Scope & { kind: 'margins' | 'paper' }) | null>(null)
  let marginButton: HTMLButtonElement | null = $state(null)
  let paperButton: HTMLButtonElement | null = $state(null)
  let lastCustom = $state<PageMargins | null>(untrack(readLastCustomMargins))
  let fieldTarget: RibbonTarget | null = null
  let fieldValues = $state.raw<Record<string, unknown> | null>(null)
  let fieldRanges: ReturnType<typeof paragraphRanges> = []
  const ownMenus = [
    'margins',
    'orient',
    'paper',
    'columns',
    'sectbreak',
    'arrange-pos',
    'arrange-wrap',
  ]
  function capture(): Scope {
    return { target: ribbon.capture(true), section, index: activeSection }
  }
  $effect(() => {
    const name = dropdown
    if (!name || !ownMenus.includes(name)) {
      menuScope = null
      return
    }
    if (menuScope?.name !== name) menuScope = { ...capture(), name }
  })
  function close() {
    setDropdown(() => null)
  }
  function toggle(name: string) {
    if (!ribbon.editable) return
    if (dropdown === name) close()
    else {
      menuScope = { ...capture(), name }
      if (name === 'margins') lastCustom = readLastCustomMargins()
      setDropdown(() => name)
    }
  }
  function valid(scope: Scope | null, selection = false) {
    return (
      !!scope &&
      !!section &&
      scope.section === section &&
      scope.index === activeSection &&
      ribbon.valid(scope.target, selection)
    )
  }
  const menuEnabled = $derived.by(() => {
    void ribbon.revision
    return valid(menuScope)
  })
  const objectEnabled = $derived.by(() => {
    void ribbon.revision
    return valid(menuScope, true)
  })
  const dialogEnabled = $derived.by(() => {
    void ribbon.revision
    return valid(dialog)
  })
  function apply(action: () => void, selection = false) {
    if (!valid(menuScope, selection)) return
    action()
    close()
  }
  const paraAttrs = $derived.by(() => {
    void ribbon.revision
    return fieldValues ?? activeParaAttrs(ribbon.editor)
  })
  const paraEnabled = $derived.by(() => {
    void ribbon.revision
    return ribbon.editable && !ribbon.editor.isDestroyed && ribbon.editor.isEditable
  })
  const protectedAttrs = $derived.by(() => {
    void ribbon.revision
    return selectedPicture(editor.state)?.attrs ?? editor.getAttributes('docProtected')
  })
  const isImage = $derived(protectedAttrs.blockType === 'image' && !!protectedAttrs.imageDataUrl)
  const boxes = $derived(protectedAttrs.textboxes as TextboxDisplay[] | null)
  const canWrap = $derived(ribbon.editable && (isImage || !!boxes?.length))
  // a run picture draws no margin-aligned position (docs-picture-tab-ui.md)
  const canPosition = $derived(
    ribbon.editable && isImage && protectedAttrs.docxIndex != null && !protectedAttrs.runPicture,
  )
  const currentWrap = $derived(
    boxes?.length ? shapeWrapOf(boxes[0]) : (protectedAttrs.imageWrap ?? null),
  )
  const activePaper = $derived(
    section ? paperSizeKeyOf(section.pageWidth, section.pageHeight) : null,
  )
  const validCustom = $derived(
    lastCustom && section && marginsFitPage(lastCustom, section.pageWidth, section.pageHeight)
      ? lastCustom
      : null,
  )
  function marginsActive(margins: PageMargins & { mirror?: true }) {
    return (
      !!section &&
      section.marginTop === margins.top &&
      section.marginBottom === margins.bottom &&
      section.marginLeft === margins.left &&
      section.marginRight === margins.right &&
      !!margins.mirror === mirrorMargins
    )
  }
  function marginCaption(margins: PageMargins & { mirror?: true }) {
    return `${t('ribbonMarginTop')} ${measure.format(margins.top)} · ${t('ribbonMarginBottom')} ${measure.format(margins.bottom)} · ${t(margins.mirror ? 'ribbonMarginInside' : 'ribbonMarginLeft')} ${measure.format(margins.left)} · ${t(margins.mirror ? 'ribbonMarginOutside' : 'ribbonMarginRight')} ${measure.format(margins.right)}`
  }
  function applyMargins(
    margins: PageMargins,
    mirror?: boolean,
    scope: Scope | null = menuScope,
  ): boolean {
    if (
      !valid(scope) ||
      !section ||
      !marginsFitPage(margins, section.pageWidth, section.pageHeight)
    )
      return false
    onSection({
      ...section,
      marginTop: margins.top,
      marginBottom: margins.bottom,
      marginLeft: margins.left,
      marginRight: margins.right,
      marginTopFixed: undefined,
      marginBottomFixed: undefined,
    })
    if (mirror !== undefined) onMirrorMargins(mirror)
    return true
  }
  function showDialog(kind: 'margins' | 'paper') {
    if (!valid(menuScope)) return
    dialog = { ...capture(), kind }
    close()
  }
  function setOrientation(orientation: SectionSettings['orientation']) {
    apply(() => {
      if (section && section.orientation !== orientation)
        onSection({
          ...section,
          orientation,
          pageWidth: section.pageHeight,
          pageHeight: section.pageWidth,
        })
    })
  }
  function setPaper(w: number, h: number) {
    apply(() => {
      if (section)
        onSection({
          ...section,
          pageWidth: section.orientation === 'landscape' ? h : w,
          pageHeight: section.orientation === 'landscape' ? w : h,
        })
    })
  }
  function applyWrap(value: string | null) {
    if (!canWrap) return
    apply(() => setFloatingWrap(editor, value), true)
  }
  function position(h: 'left' | 'center' | 'right', v: 'top' | 'center' | 'bottom') {
    if (!canPosition) return
    apply(
      () =>
        editor
          .chain()
          .focus()
          .updateAttributes('docProtected', {
            imageWrap: h === 'right' ? 'square-right' : 'square-left',
            imagePosH: h,
            imagePosV: v,
            imageOffsetXEmu: null,
            imageOffsetYEmu: null,
          })
          .run(),
      true,
    )
  }
  function captureField() {
    fieldTarget = ribbon.capture()
    fieldRanges = paragraphRanges(fieldTarget.state.selection)
    fieldValues = activeParaAttrs(fieldTarget.editor)
  }
  function commitPara(attr: string, twips: number | null) {
    const target = fieldTarget
    if (!target || !ribbon.valid(target)) return
    const ranges = fieldRanges
    target.editor.view.dispatch(closeHistory(target.editor.state.tr))
    runUiOps(
      target.editor,
      ranges.map((range) => ({
        op: 'setParagraphAttrs',
        target: { range },
        // an explicit zero overrides the style
        attrs: { [attr]: twips },
      })),
      { focus: false },
    )
    target.editor.view.dispatch(closeHistory(target.editor.state.tr))
    // Arrow steps keep their captured ranges; only our own document change is accepted.
    fieldTarget = { ...target, state: target.editor.state }
    fieldValues = { ...fieldValues, [attr]: twips }
  }
  function releaseField(event: FocusEvent) {
    const target = fieldTarget
    fieldTarget = null
    fieldValues = null
    // Enter blurs the field to nowhere; refocus now, not a frame later over the next control.
    if (!event.relatedTarget && target) focusDocumentNow(target.editor)
  }
  const indents = [
    ['indentLeft', 'ribbonIndentLeft'],
    ['indentRight', 'ribbonIndentRight'],
  ] as const
  const spaces = [
    ['spaceBefore', 'ribbonSpaceBefore'],
    ['spaceAfter', 'ribbonSpaceAfter'],
  ] as const
  const breaks: [StringKey, StringKey, () => unknown][] = [
    ['ribbonBreakPage', 'ribbonBreakPageDesc', () => insertPageBreak(editor)],
    ['ribbonBreakColumn', 'ribbonBreakColumnDesc', () => insertColumnBreak(editor)],
    [
      'ribbonBreakTextWrapping',
      'ribbonBreakTextWrappingDesc',
      () => insertTextWrappingBreak(editor),
    ],
  ]
  const sectionBreaks = [
    ['nextPage', 'ribbonBreakNextPage', 'ribbonBreakNextPageDesc'],
    ['continuous', 'ribbonBreakContinuous', 'ribbonBreakContinuousDesc'],
    ['evenPage', 'ribbonBreakEvenPage', 'ribbonBreakEvenPageDesc'],
    ['oddPage', 'ribbonBreakOddPage', 'ribbonBreakOddPageDesc'],
  ] as const
</script>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <Menu
      name="margins"
      command="layout.margins"
      label={t('ribbonMargins')}
      icon="Margins"
      open={dropdown === 'margins' && !!section}
      disabled={!enabled}
      onToggle={() => toggle('margins')}
      onClose={close}
      bind:button={marginButton}
      detail={activeSection !== null
        ? t('ribbonPageSetupSectionTip', { n: activeSection + 1 })
        : undefined}
    >
      {#if validCustom}<button
          data-command="layout.margin-last-custom"
          aria-label={t('ribbonMarginLastCustom')}
          aria-pressed={marginsActive(validCustom)}
          disabled={!menuEnabled}
          class:active={marginsActive(validCustom)}
          onclick={() => {
            if (applyMargins(validCustom)) close()
          }}><b>{t('ribbonMarginLastCustom')}</b><span>{marginCaption(validCustom)}</span></button
        >{/if}
      {#each MARGIN_PRESETS as margins}<button
          data-command="layout.margins"
          data-value={margins.key}
          aria-label={t(margins.nameKey)}
          aria-pressed={marginsActive(margins)}
          disabled={!menuEnabled ||
            !section ||
            !marginsFitPage(margins, section.pageWidth, section.pageHeight)}
          class:active={marginsActive(margins)}
          onclick={() => {
            if (applyMargins(margins, !!margins.mirror)) close()
          }}><b>{t(margins.nameKey)}</b><span>{marginCaption(margins)}</span></button
        >{/each}
      <button
        data-opens="dialog.margins"
        data-command="layout.margins-custom"
        disabled={!menuEnabled}
        onclick={() => showDialog('margins')}><b>{t('ribbonMarginCustom')}</b></button
      >
    </Menu>
    <Menu
      name="orient"
      command="layout.orient"
      label={t('ribbonOrientation')}
      icon="Orientation"
      open={dropdown === 'orient' && !!section}
      disabled={!enabled}
      onToggle={() => toggle('orient')}
      onClose={close}
    >
      {#each ['portrait', 'landscape'] as orientation}<button
          data-command="layout.orient"
          data-value={orientation}
          aria-pressed={section?.orientation === orientation}
          disabled={!menuEnabled}
          class:active={section?.orientation === orientation}
          onclick={() => setOrientation(orientation as SectionSettings['orientation'])}
          ><b>{t(orientation === 'portrait' ? 'ribbonPortrait' : 'ribbonLandscape')}</b></button
        >{/each}
    </Menu>
    <Menu
      name="paper"
      command="layout.paper"
      label={t('ribbonPaperSize')}
      icon="PageSize"
      open={dropdown === 'paper' && !!section}
      disabled={!enabled}
      onToggle={() => toggle('paper')}
      onClose={close}
      bind:button={paperButton}
      scroll
    >
      {#each PAPER_SIZES as paper}<button
          data-command="layout.paper"
          data-value={paper.key}
          aria-label={paper.key === 'letter' ? t('ribbonPaperLetter') : paper.name}
          aria-pressed={activePaper === paper.key}
          disabled={!menuEnabled}
          class:active={activePaper === paper.key}
          onclick={() => setPaper(paper.w, paper.h)}
          ><b>{paper.key === 'letter' ? t('ribbonPaperLetter') : paper.name}</b><span
            >{paperSizeCaption(paper.w, paper.h, measure.format)}</span
          ></button
        >{/each}
      <button
        data-opens="dialog.paper-size"
        data-command="layout.paper-more"
        disabled={!menuEnabled}
        onclick={() => showDialog('paper')}><b>{t('ribbonMorePaperSizes')}</b></button
      >
    </Menu>
    <Menu
      name="columns"
      command="layout.columns"
      label={t('ribbonColumns')}
      icon="Columns"
      active={!!section && section.columns > 1}
      open={dropdown === 'columns' && !!section}
      disabled={!enabled}
      onToggle={() => toggle('columns')}
      onClose={close}
    >
      {#each [1, 2, 3] as count}<button
          data-command="layout.columns"
          data-value={count}
          aria-pressed={section?.columns === count}
          disabled={!menuEnabled}
          class:active={section?.columns === count}
          onclick={() =>
            apply(() => {
              if (section) onSection({ ...section, columns: count })
            })}
          >{t(
            count === 1
              ? 'ribbonOneColumn'
              : count === 2
                ? 'ribbonTwoColumns'
                : 'ribbonThreeColumns',
          )}</button
        >{/each}
    </Menu>
    <Menu
      name="sectbreak"
      command="layout.sectbreak"
      label={t('ribbonBreaks')}
      tip={t('ribbonBreaksTip')}
      icon="PageBreak"
      open={dropdown === 'sectbreak'}
      disabled={!enabled}
      onToggle={() => toggle('sectbreak')}
      onClose={close}
    >
      <div class="layout-menu-head">{t('ribbonBreaksPageGroup')}</div>
      {#each breaks as [label, description, action]}<button
          data-command="layout.sectbreak"
          data-value={label}
          aria-label={t(label)}
          disabled={!objectEnabled}
          onclick={() => apply(action, true)}><b>{t(label)}</b><span>{t(description)}</span></button
        >{/each}
      <div class="layout-menu-head">{t('ribbonSectionBreak')}</div>
      {#each sectionBreaks as [kind, label, description]}<button
          data-command="layout.section-break"
          data-value={kind}
          aria-label={t(label)}
          disabled={!objectEnabled}
          onclick={() => apply(() => onInsertSectionBreak(kind), true)}
          ><b>{t(label)}</b><span>{t(description)}</span></button
        >{/each}
    </Menu>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupPageSetup')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items layout-para">
    <div class="layout-col">
      {#each indents as [attr, label]}
        <label class="layout-num" data-tip={t(label)}
          ><span>{t(label)}</span><LengthInput
            value={Number(paraAttrs[attr]) || 0}
            min={-(section?.pageWidth ?? 12240)}
            max={section?.pageWidth ?? 12240}
            disabled={!paraEnabled}
            ariaLabel={t(label)}
            command={`layout.${attr}`}
            onCommit={(value) => commitPara(attr, value)}
            onEnter={() => (document.activeElement as HTMLElement | null)?.blur()}
            onFocus={captureField}
            onBlur={releaseField}
          /></label
        >
      {/each}
    </div>
    <div class="layout-col">
      {#each spaces as [attr, label]}
        <label
          class="layout-num"
          data-tip={t(label)}
          onfocusin={captureField}
          onfocusout={releaseField}
          ><span>{t(label)}</span><UnitField
            value={(Number(paraAttrs[attr]) || 0) / 20}
            unit="pt"
            allowEmpty
            min={0}
            max={400}
            disabled={!paraEnabled}
            label={t(label)}
            blurOnEnter
            attrs={{ 'data-command': `layout.${attr}` }}
            onCommit={(value) => commitPara(attr, Math.round((value ?? 0) * 20))}
          /></label
        >
      {/each}
    </div>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupParagraph')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    <Menu
      name="arrange-pos"
      command="layout.arrange-pos"
      label={t('ribbonPosition')}
      icon="Position"
      open={dropdown === 'arrange-pos'}
      disabled={!canPosition}
      onToggle={() => toggle('arrange-pos')}
      onClose={close}
    >
      <button
        aria-pressed={!currentWrap}
        disabled={!objectEnabled || !canPosition}
        class:active={!currentWrap}
        onclick={() => applyWrap(null)}><b>{t('appWrapInline')}</b></button
      >
      <div class="pos-grid">
        {#each ['top', 'center', 'bottom'] as v}{#each ['left', 'center', 'right'] as h}<button
              aria-pressed={protectedAttrs.imagePosH === h && protectedAttrs.imagePosV === v}
              disabled={!objectEnabled || !canPosition}
              class={`pos-cell ph-${h} pv-${v}${protectedAttrs.imagePosH === h && protectedAttrs.imagePosV === v ? ' active' : ''}`}
              data-tip={t('ribbonPosition')}
              aria-label={t('ribbonPosition')}
              onclick={() =>
                position(h as 'left' | 'center' | 'right', v as 'top' | 'center' | 'bottom')}
              ><span class="pos-dot"></span></button
            >{/each}{/each}
      </div>
    </Menu>
    <Menu
      name="arrange-wrap"
      command="layout.arrange-wrap"
      label={t('ribbonWrapText')}
      icon="WrapText"
      open={dropdown === 'arrange-wrap'}
      disabled={!canWrap}
      onToggle={() => toggle('arrange-wrap')}
      onClose={close}
    >
      {#each WRAP_OPTIONS as option}<button
          aria-pressed={currentWrap === option.value}
          disabled={!objectEnabled || !canWrap}
          class:active={currentWrap === option.value}
          onclick={() => applyWrap(option.value)}><b>{t(option.labelKey)}</b></button
        >{/each}
    </Menu>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupArrange')}</div>
</div>
{#if dialog?.kind === 'margins' && dialog.section && docsDialogs.margins.need() && MarginDialog}
  <MarginDialog
    margins={{
      top: dialog.section.marginTop,
      right: dialog.section.marginRight,
      bottom: dialog.section.marginBottom,
      left: dialog.section.marginLeft,
    }}
    mirror={mirrorMargins}
    pageWidth={dialog.section.pageWidth}
    pageHeight={dialog.section.pageHeight}
    {lang}
    canEdit={dialogEnabled}
    returnFocus={marginButton}
    onApply={(margins, mirror) => {
      if (!applyMargins(margins, mirror, dialog)) return
      writeLocalPref(LAST_CUSTOM_MARGINS_KEY, JSON.stringify(margins))
      lastCustom = margins
    }}
    onClose={() => {
      dialog = null
    }}
  />
{:else if dialog?.kind === 'paper' && dialog.section && docsDialogs.paperSize.need() && PaperSizeDialog}
  <PaperSizeDialog
    section={dialog.section}
    multiSection={dialog.index !== null}
    {lang}
    canEdit={dialogEnabled}
    returnFocus={paperButton}
    onApply={(w, h, scope) => {
      if (!valid(dialog) || !section) return
      const orientation = w === h ? section.orientation : w > h ? 'landscape' : 'portrait'
      if (scope === 'document') onPaperSizeAll(Math.min(w, h), Math.max(w, h), orientation)
      else onSection({ ...section, pageWidth: w, pageHeight: h, orientation })
    }}
    onClose={() => {
      dialog = null
    }}
  />
{/if}
