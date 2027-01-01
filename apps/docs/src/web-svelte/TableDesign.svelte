<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { TableLook } from '@gladoffice/docx-engine'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { setCellAttr } from '@tiptap/pm/tables'
  import {
    TABLE_BORDER_MENU,
    setSelectionBorders,
    type TableBorderMode,
  } from '@gladoffice/docs-core/editor/table-borders'
  import {
    DEFAULT_TABLE_LOOK,
    applyTablePreset,
    updateSelectedTableAttrs,
    setTableLookOption,
  } from '@gladoffice/docs-core/editor/table-properties'
  import type { TableDesignProps } from '../renderer/table-ribbon-props'
  import { createTableRibbonState } from '../renderer/table-ribbon-state.svelte'
  import {
    TABLE_PRESETS,
    TABLE_LOOK_OPTIONS,
    TABLE_BORDER_ITEMS,
    BORDER_STYLE_OPTIONS,
    tablePen,
    rememberTablePen,
  } from '../renderer/table-ribbon-model'
  import Icon from './TableRibbonIcon.svelte'
  import Menu from './TableRibbonMenu.svelte'
  import Palette from './RibbonColorPalette.svelte'
  import Dropdown from './DialogDropdown.svelte'
  let {
    editor,
    canEdit,
    documentKey,
    dropdown,
    setDropdown,
    styles,
    lang,
  }: TableDesignProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const ribbon = createTableRibbonState(
    () => editor,
    () => canEdit,
    () => documentKey,
    () => dropdown,
    (update) => setDropdown(update),
  )
  let pen = $state(untrack(() => ({ ...tablePen(editor) })))
  $effect(() => rememberTablePen(editor, pen))
  const look = $derived((ribbon.info?.attrs.tblLook as TableLook | null) ?? DEFAULT_TABLE_LOOK)
  const imported = $derived(
    [...(styles?.values() ?? [])].filter(
      ({ type, styleId }) =>
        type === 'table' &&
        styleId !== 'TableNormal' &&
        !TABLE_PRESETS.some((preset) => preset.styleId === styleId),
    ),
  )
  function borders(mode: TableBorderMode, fromMenu = false) {
    const target = fromMenu ? ribbon.target : ribbon.actions.capture()
    if (!ribbon.actions.valid(target)) return
    pen.mode = mode
    ribbon.actions.run(
      setSelectionBorders(mode, { style: pen.style, szEighths: pen.width, color: pen.color }),
      target,
    )
    ribbon.close()
  }
</script>

<div class="table-ribbon-body">
  <div class="table-tool-group">
    <div class="table-style-gallery">
      <button
        class="table-style-card"
        disabled={!ribbon.editable}
        data-tip={t('ribbonRemoveTableStyleTip')}
        data-command="table-design.ribbonNoStyle"
        aria-label={t('ribbonNoStyle')}
        onclick={() => ribbon.actions.run(updateSelectedTableAttrs({ tblStyleId: null }))}
        ><span class="table-style-card-grid plain"></span><span>{t('ribbonNoStyle')}</span></button
      >
      {#each TABLE_PRESETS as preset}<button
          aria-pressed={ribbon.info?.attrs.tblStyleId === preset.styleId}
          class={`table-style-card${ribbon.info?.attrs.tblStyleId === preset.styleId ? ' active' : ''}`}
          disabled={!ribbon.editable}
          data-tip={t(preset.label)}
          onclick={() => ribbon.actions.run(applyTablePreset(preset))}
          ><span
            class="table-style-card-grid"
            style:border-color={`#${preset.line}`}
            style:border-top-color={`#${preset.headerFill ?? 'FFFFFF'}`}
            style:background={`repeating-linear-gradient(to bottom,#${preset.bandFill ?? 'FFFFFF'} 0 50%,#FFFFFF 50% 100%)`}
          ></span><span>{t(preset.label)}</span></button
        >{/each}
      {#each imported as info (info.styleId)}<button
          aria-pressed={ribbon.info?.attrs.tblStyleId === info.styleId}
          class={`table-style-card${ribbon.info?.attrs.tblStyleId === info.styleId ? ' active' : ''}`}
          disabled={!ribbon.editable}
          data-tip={t('ribbonApplyTableStyleTip', { name: info.name })}
          onclick={() => ribbon.actions.run(updateSelectedTableAttrs({ tblStyleId: info.styleId }))}
          ><span
            class="table-style-card-grid"
            style:background={info.tableDisplay?.fill ? `#${info.tableDisplay.fill}` : undefined}
            style:border-top-color={info.tableDisplay?.firstRow?.fill
              ? `#${info.tableDisplay.firstRow.fill}`
              : undefined}
          ></span><span>{info.name}</span></button
        >{/each}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupTableStyles')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-style-options">
      {#each TABLE_LOOK_OPTIONS as [key, label]}<button
          class={`table-option-toggle table-tool-button${look[key] ? ' active' : ''}`}
          disabled={!ribbon.editable}
          aria-pressed={look[key]}
          data-command={`table-design.look-${key}`}
          onclick={() => ribbon.actions.run(setTableLookOption(key, !look[key]))}
          ><span class="table-option-check" aria-hidden="true"></span><span>{t(label)}</span
          ></button
        >{/each}
    </div>
    <div class="ribbon-group-label">{t('ribbonTableStyleOptions')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <Menu
        name="tableShading"
        label={t('ribbonGroupShading')}
        icon="Shading"
        open={dropdown === 'tableShading'}
        disabled={!ribbon.editable}
        onToggle={() => ribbon.toggle('tableShading')}
        onClose={ribbon.close}
        palette
      >
        <Palette
          current={(ribbon.info?.cell.fill as string | null) ?? null}
          noneLabel={t('ribbonNoColor')}
          {lang}
          canEdit={ribbon.menuEnabled}
          onPick={(hex) => {
            ribbon.actions.run(setCellAttr('fill', hex), ribbon.target)
            ribbon.close()
          }}
        />
      </Menu>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupShading')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group table-tool-borders">
    <Menu
      name="tableBorders"
      label={t('ribbonGroupBorders')}
      open={dropdown === 'tableBorders'}
      disabled={!ribbon.editable}
      onToggle={() => ribbon.toggle('tableBorders')}
      onClose={ribbon.close}
      buttonClass="table-split-caret"
      wrapClass="table-split"
      caretOnly
    >
      {#snippet leading()}<button
          class="table-split-main"
          data-command="table-design.borders"
          aria-label={t('ribbonGroupBorders')}
          disabled={!ribbon.editable}
          data-tip={t(TABLE_BORDER_ITEMS[pen.mode].label)}
          onclick={() => borders(pen.mode)}
          ><Icon kind={TABLE_BORDER_ITEMS[pen.mode].icon} /><span>{t('ribbonGroupBorders')}</span
          ></button
        >{/snippet}
      {#each TABLE_BORDER_MENU as mode}<button
          aria-pressed={mode === pen.mode}
          class:active={mode === pen.mode}
          disabled={!ribbon.menuEnabled}
          onclick={() => borders(mode, true)}
          ><Icon kind={TABLE_BORDER_ITEMS[mode].icon} size={17} /><span
            >{t(TABLE_BORDER_ITEMS[mode].label)}</span
          ></button
        >{/each}
    </Menu>
    <div class="table-border-opts">
      <span class="table-border-style" data-tip={t('ribbonBorderStyle')}
        ><Dropdown
          value={pen.style}
          options={BORDER_STYLE_OPTIONS}
          ariaLabel={t('ribbonBorderStyle')}
          command="table-design.border-style"
          disabled={!ribbon.editable}
          onPick={(value) => {
            if (ribbon.editable) pen.style = value
          }}
        /></span
      >
      <span data-tip={t('ribbonBorderWidth')}
        ><Dropdown
          value={String(pen.width)}
          options={[4, 8, 12, 18, 24].map((value) => ({
            value: String(value),
            label: t('ribbonPtValue', { n: value / 8 }),
          }))}
          ariaLabel={t('ribbonBorderWidth')}
          command="table-design.border-width"
          disabled={!ribbon.editable}
          onPick={(value) => {
            if (ribbon.editable) pen.width = Number(value)
          }}
        /></span
      >
      <Menu
        name="tableBorderColor"
        label={t('ribbonBorderColor')}
        open={dropdown === 'tableBorderColor'}
        disabled={!ribbon.editable}
        onToggle={() => ribbon.toggle('tableBorderColor')}
        onClose={ribbon.close}
        buttonClass="table-pen-color"
        swatch={pen.color}
        palette
      >
        <Palette
          current={pen.color}
          noneLabel={t('ribbonAutomatic')}
          {lang}
          canEdit={ribbon.menuEnabled}
          onPick={(hex) => {
            if (ribbon.actions.valid(ribbon.target)) pen.color = hex ?? '000000'
            ribbon.close()
          }}
        />
      </Menu>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupBorders')}</div>
  </div>
</div>
