<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    THEME_PRESETS,
    THEME_FONT_PRESETS,
    THEME_COLOR_PRESETS,
    WATERMARK_KEYS,
    type DesignTabProps,
  } from '../renderer/design-ribbon-model'
  import { createPageRibbonState, type RibbonTarget } from '../renderer/page-ribbon-state.svelte'
  import Menu from './PageRibbonMenu.svelte'
  import Palette from './RibbonColorPalette.svelte'
  import Dialog from './Dialog.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  let {
    editor,
    hasDoc,
    dropdown,
    setDropdown,
    pageColor,
    onPageColor,
    section,
    onSection,
    watermark,
    onWatermark,
    themeFonts,
    onThemeFonts,
    onThemeColors,
    onTheme,
    onImportDesignMd,
    lang,
  }: DesignTabProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const ribbon = createPageRibbonState(
    () => editor,
    () => hasDoc,
  )
  let menuTarget = $state.raw<{
    name: string
    target: RibbonTarget
    section: typeof section
  } | null>(null)
  let promptTarget = $state.raw<RibbonTarget | null>(null)
  let watermarkDraft = $state('')
  let watermarkButton: HTMLButtonElement | null = $state(null)
  let watermarkInput = $state<HTMLInputElement>()
  const ownMenus = ['theme', 'themefonts', 'themecolors', 'pagecolor', 'watermark', 'pgborders']
  $effect(() => {
    const name = dropdown
    if (!name || !ownMenus.includes(name)) {
      menuTarget = null
      return
    }
    if (menuTarget?.name !== name) menuTarget = { name, target: ribbon.capture(true), section }
  })
  function close() {
    setDropdown(() => null)
  }
  function toggle(name: string) {
    if (!ribbon.editable) return
    if (dropdown === name) close()
    else {
      menuTarget = { name, target: ribbon.capture(true), section }
      setDropdown(() => name)
    }
  }
  function valid(border = false) {
    return (
      !!menuTarget && ribbon.valid(menuTarget.target) && (!border || menuTarget.section === section)
    )
  }
  const menuEnabled = $derived.by(() => {
    void ribbon.revision
    return valid()
  })
  function apply(action: () => void, border = false) {
    if (!valid(border)) return
    action()
    close()
  }
  async function customWatermark() {
    if (!valid()) return
    promptTarget = ribbon.capture(true)
    watermarkDraft = watermark ?? ''
    close()
    await tick()
    if (promptTarget && watermarkInput?.isConnected) {
      watermarkInput.focus()
      watermarkInput.select()
    }
  }
  const promptEnabled = $derived.by(() => {
    void ribbon.revision
    return !!promptTarget && ribbon.valid(promptTarget)
  })
  function submitWatermark() {
    if (!promptTarget || !ribbon.valid(promptTarget)) return
    if (watermarkDraft !== (watermark ?? '')) onWatermark(watermarkDraft.trim() || null)
    promptTarget = null
  }
  // Themes › Import DESIGN.md… (docs/spec/stylepick.md 8.1)
  let designMdInput = $state<HTMLInputElement>()
  function pickDesignMd() {
    if (!valid()) return
    close()
    designMdInput?.click()
  }
  async function designMdPicked(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (file) onImportDesignMd?.(await file.text())
  }
  const watermarkPresets = $derived([
    ...WATERMARK_KEYS.map((key) => t(key)),
    ...(lang !== 'en' ? ['CONFIDENTIAL', 'DRAFT'] : []),
  ])
</script>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <Menu
      name="theme"
      command="design.theme"
      label={t('ribbonThemes')}
      tip={t('ribbonThemesTip')}
      icon="Theme"
      open={dropdown === 'theme'}
      disabled={!ribbon.editable}
      onToggle={() => toggle('theme')}
      onClose={close}
    >
      {#each THEME_PRESETS as preset}<button
          data-command="design.theme"
          data-value={preset.nameKey}
          disabled={!menuEnabled}
          onclick={() => apply(() => onTheme(preset.fonts, preset.colors))}
        >
          <span class="theme-accent-row"
            >{#each ['accent1', 'accent2', 'accent3', 'accent4'] as key}<span
                class="theme-accent-dot"
                style:background={`#${preset.colors[key as 'accent1']}`}
              ></span>{/each}</span
          >{t(preset.nameKey)}</button
        >{/each}
      <button
        disabled={!menuEnabled}
        onclick={pickDesignMd}
        data-import-designmd
        data-command="design.import-design-md">{t('importDesignMd')}</button
      >
    </Menu>
    <input
      bind:this={designMdInput}
      type="file"
      accept=".md,.markdown,text/markdown,text/plain"
      hidden
      onchange={designMdPicked}
      data-designmd-file
    />
    <Menu
      name="themefonts"
      command="design.themefonts"
      label={t('ribbonFonts')}
      tip={t('ribbonThemeFontsTip')}
      icon="ThemeFonts"
      open={dropdown === 'themefonts'}
      disabled={!ribbon.editable}
      onToggle={() => toggle('themefonts')}
      onClose={close}
    >
      {#each THEME_FONT_PRESETS as preset}<button
          data-command="design.themefonts"
          data-value={preset.nameKey}
          aria-pressed={themeFonts?.minor === preset.fonts.minor &&
            themeFonts?.major === preset.fonts.major}
          disabled={!menuEnabled}
          class:active={themeFonts?.minor === preset.fonts.minor &&
            themeFonts?.major === preset.fonts.major}
          onclick={() => apply(() => onThemeFonts(preset.fonts))}>{t(preset.nameKey)}</button
        >{/each}
    </Menu>
    <Menu
      name="themecolors"
      command="design.themecolors"
      label={t('ribbonColors')}
      tip={t('ribbonThemeColorsTip')}
      icon="ThemeColors"
      open={dropdown === 'themecolors'}
      disabled={!ribbon.editable}
      onToggle={() => toggle('themecolors')}
      onClose={close}
    >
      {#each THEME_COLOR_PRESETS as preset}<button
          data-command="design.themecolors"
          data-value={preset.nameKey}
          disabled={!menuEnabled}
          onclick={() => apply(() => onThemeColors(preset.colors))}
        >
          <span class="theme-accent-row"
            >{#each ['accent1', 'accent2', 'accent3', 'accent4'] as key}<span
                class="theme-accent-dot"
                style:background={`#${preset.colors[key as 'accent1']}`}
              ></span>{/each}</span
          >{t(preset.nameKey)}</button
        >{/each}
    </Menu>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupDocFormatting')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    <Menu
      name="pagecolor"
      command="design.pagecolor"
      label={t('ribbonPageColor')}
      tip={t('ribbonPageColorTip')}
      icon="PageColor"
      color={pageColor}
      open={dropdown === 'pagecolor'}
      disabled={!ribbon.editable}
      onToggle={() => toggle('pagecolor')}
      onClose={close}
      palette
    >
      <Palette
        current={pageColor}
        noneLabel={t('ribbonNoColor')}
        {lang}
        canEdit={menuEnabled}
        onPick={(hex) => apply(() => onPageColor(hex))}
      />
    </Menu>
    <Menu
      name="watermark"
      command="design.watermark"
      label={t('ribbonWatermark')}
      tip={t('ribbonWatermarkTip')}
      icon="Watermark"
      active={!!watermark}
      open={dropdown === 'watermark'}
      disabled={!ribbon.editable}
      onToggle={() => toggle('watermark')}
      onClose={close}
      bind:button={watermarkButton}
    >
      {#each watermarkPresets as text, index}<button
          data-command="design.watermark"
          data-value={WATERMARK_KEYS[index] ?? text}
          aria-pressed={watermark === text}
          disabled={!menuEnabled}
          class:active={watermark === text}
          onclick={() => apply(() => onWatermark(text))}>{text}</button
        >{/each}
      <button
        data-opens="dialog.watermark-custom"
        data-command="design.watermark-custom"
        disabled={!menuEnabled}
        onclick={customWatermark}>{t('ribbonWatermarkCustom')}</button
      >
      <button
        data-command="design.watermark"
        data-value="remove"
        aria-pressed={!watermark}
        disabled={!menuEnabled}
        class:active={!watermark}
        onclick={() => apply(() => onWatermark(null))}>{t('ribbonWatermarkRemove')}</button
      >
    </Menu>
    <Menu
      name="pgborders"
      command="design.pgborders"
      label={t('ribbonPageBorders')}
      tip={t('ribbonPageBordersTip')}
      icon="PageBorders"
      active={!!section?.pageBorder}
      open={dropdown === 'pgborders' && !!section}
      disabled={!ribbon.editable || !section}
      onToggle={() => toggle('pgborders')}
      onClose={close}
    >
      {#each [true, false] as border}<button
          data-command="design.pgborders"
          data-value={border ? 'box' : 'none'}
          aria-pressed={section?.pageBorder === border}
          disabled={!menuEnabled || menuTarget?.section !== section}
          class:active={section?.pageBorder === border}
          onclick={() =>
            apply(() => {
              if (section) onSection({ ...section, pageBorder: border })
            }, true)}>{t(border ? 'ribbonPageBorderBox' : 'ribbonNone')}</button
        >{/each}
    </Menu>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupPageBackground')}</div>
</div>
{#if promptTarget}
  <Dialog
    {lang}
    label={t('ribbonWatermarkCustomTitle')}
    onClose={() => {
      promptTarget = null
    }}
    returnFocus={watermarkButton}
  >
    <label
      ><input
        bind:this={watermarkInput}
        bind:value={watermarkDraft}
        disabled={!promptEnabled}
        placeholder={t('ribbonWatermarkPh')}
        aria-label={t('ribbonWatermarkCustomTitle')}
        onkeydown={(event) => {
          if (event.key === 'Enter' && !isComposing(event)) {
            event.preventDefault()
            submitWatermark()
          }
        }}
      /></label
    >
    <div class="gladoffice-dialog-actions">
      <button
        onclick={() => {
          promptTarget = null
        }}>{t('appCancel')}</button
      ><button class="gladoffice-dialog-primary" disabled={!promptEnabled} onclick={submitWatermark}
        >{t('appOk')}</button
      >
    </div>
  </Dialog>
{/if}
