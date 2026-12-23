<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    createPictureTabActions,
    PICTURE_TWIPS_MIN,
    PICTURE_TWIPS_MAX,
    type Model3dCommand,
    type PictureTabProps,
    type PictureTarget,
  } from '../renderer/picture-tab-actions'
  import { createPageRibbonState } from '../renderer/page-ribbon-state.svelte'
  import { pxToTwips } from '../renderer/units'
  import { WRAP_OPTIONS } from '../renderer/wrap-options'
  import Dropdown from './DialogDropdown.svelte'
  import LengthInput from './LengthInput.svelte'
  import Icon from './PictureTabIcon.svelte'
  import { FEATURE_3D } from '@gladoffice/platform/features'

  let props: PictureTabProps & { lang: Lang } = $props()
  const actions = createPictureTabActions(() => props)
  const ribbonState = createPageRibbonState(
    () => props.mainEditor,
    () => props.canEdit,
  )
  const t = (key: StringKey) => translate(props.lang, key)
  const imageKey = $derived(props.formatState.imageKey)
  // read through the ribbon's spread, a prop follows every new set of commands: only another
  // value may reset the tab
  const mainEditor = $derived(props.mainEditor)
  const documentKey = $derived(props.documentKey)
  const disabled = $derived.by(() => {
    void ribbonState.revision
    return !actions.canEdit()
  })
  // a 3D picture's poster is drawn again from its model: picture edits would not last
  const model3d = $derived(props.formatState.imageModel3d)
  const pictureDisabled = $derived(disabled || model3d)
  const bytesDisabled = $derived.by(() => {
    void ribbonState.revision
    return pictureDisabled || !actions.canReplace()
  })
  const alignDisabled = $derived.by(() => {
    void ribbonState.revision
    return disabled || !actions.canAlign()
  })
  const alignment = $derived.by(() => {
    void ribbonState.revision
    return actions.alignment()
  })
  function model3dCommand(command: Model3dCommand) {
    if (actions.canEdit()) props.onModel3d?.(command)
  }
  let lockAspect = $state(true)
  let resetting = $state(false)
  let widthTarget: PictureTarget | undefined
  let heightTarget: PictureTarget | undefined
  let wrapTarget: PictureTarget | undefined
  $effect(() => {
    void imageKey
    void mainEditor
    void documentKey
    lockAspect = true
    widthTarget = heightTarget = wrapTarget = undefined
  })
  onDestroy(() => actions.dispose())
  const aligns = [
    ['left', 'AlignLeft', 'ribbonAlignLeftTip'],
    ['center', 'AlignCenter', 'ribbonAlignCenterTip'],
    ['right', 'AlignRight', 'ribbonAlignRightTip'],
  ] as const
  function open(kind: 'crop' | 'cutout') {
    if (actions.canReplace()) props.onOpenPictureDialog(kind)
  }
  function replace() {
    if (actions.canReplace()) void props.onReplacePicture()
  }
  async function reset() {
    if (resetting || !actions.canEdit()) return
    const owner = props.mainEditor
    const openedKey = documentKey
    const selected = imageKey
    // Leave the size field before decoding so its committed value can refresh.
    owner.view.focus()
    if (
      props.mainEditor !== owner ||
      documentKey !== openedKey ||
      imageKey !== selected ||
      !actions.canEdit()
    )
      return
    resetting = true
    try {
      await actions.reset()
    } finally {
      resetting = false
    }
  }
  function size(dim: 'w' | 'h', twips: number | null) {
    if (twips === null) return
    const target = dim === 'w' ? widthTarget : heightTarget
    if (actions.size(dim, twips, lockAspect, target)) {
      if (dim === 'w') widthTarget = actions.capture()
      else heightTarget = actions.capture()
    }
  }
</script>

<div class="table-ribbon-body" data-testid="docs-picture-format">
  {#if model3d}
    <!-- the 3D model group loads with the first 3D picture selected (docs-model3d.md) -->
    {#await import('./PictureTab3d.svelte') then { default: Model3dGroup }}
      <Model3dGroup
        {disabled}
        {t}
        with3d={props.with3d ?? FEATURE_3D}
        canEditInTab={!!props.canEditModel3dInTab}
        onCommand={model3dCommand}
      />
    {/await}
  {/if}
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <button
        class="rb-big"
        disabled={bytesDisabled}
        data-tip={t('ribbonRemoveBg')}
        data-command="picture.ribbonRemoveBg"
        onclick={() => open('cutout')}
      >
        <span class="rb-big-icon"><Icon kind="RemoveBg" size={28} /></span><span
          >{t('ribbonRemoveBg')}</span
        >
      </button>
      <button
        class="rb-big"
        disabled={bytesDisabled}
        data-tip={t('ribbonCropTip')}
        data-command="picture.ribbonCrop"
        aria-label={t('ribbonCrop')}
        onclick={() => open('crop')}
      >
        <span class="rb-big-icon"><Icon kind="Crop" size={28} /></span><span>{t('ribbonCrop')}</span
        >
      </button>
      <button
        class="rb-big"
        disabled={bytesDisabled}
        data-tip={t('ribbonReplacePictureTip')}
        data-command="picture.ribbonReplacePicture"
        aria-label={t('ribbonReplacePicture')}
        onclick={replace}
      >
        <span class="rb-big-icon"><Icon kind="ReplacePicture" size={28} /></span><span
          >{t('ribbonReplacePicture')}</span
        >
      </button>
      <div class="rb-col">
        <button
          class="rb-small"
          disabled={pictureDisabled}
          data-command="picture.ribbonRotateRight"
          onclick={() => actions.rotate(90)}
          ><Icon kind="RotateRight" size={18} /><span>{t('ribbonRotateRight')}</span></button
        >
        <button
          class="rb-small"
          disabled={pictureDisabled}
          data-command="picture.ribbonRotateLeft"
          onclick={() => actions.rotate(-90)}
          ><Icon kind="RotateLeft" size={18} /><span>{t('ribbonRotateLeft')}</span></button
        >
      </div>
      <div class="rb-col">
        <button
          class="rb-small"
          class:active={props.formatState.imageFlipH}
          aria-pressed={props.formatState.imageFlipH}
          disabled={pictureDisabled}
          data-command="picture.ribbonFlipH"
          onclick={() => actions.flip('h')}
          ><Icon kind="FlipH" size={18} /><span>{t('ribbonFlipH')}</span></button
        >
        <button
          class="rb-small"
          class:active={props.formatState.imageFlipV}
          aria-pressed={props.formatState.imageFlipV}
          disabled={pictureDisabled}
          data-command="picture.ribbonFlipV"
          onclick={() => actions.flip('v')}
          ><Icon kind="FlipV" size={18} /><span>{t('ribbonFlipV')}</span></button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupAdjust')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row rb-wrap-dd">
      {#key props.mainEditor}{#key props.documentKey}{#key imageKey}
            <Dropdown
              value={props.formatState.imageWrap ?? ''}
              ariaLabel={t('ribbonWrapText')}
              command="picture.ribbonWrapText"
              {disabled}
              options={WRAP_OPTIONS.map((option) => ({
                value: option.value ?? '',
                label: t(option.labelKey),
              }))}
              onOpen={() => {
                wrapTarget = actions.capture()
              }}
              onPick={(value) => actions.wrap(value, wrapTarget)}
            />
          {/key}{/key}{/key}
    </div>
    <div class="table-tool-row">
      {#each aligns as [value, icon, label]}
        <button
          class="table-tool-button"
          class:active={alignment === value}
          aria-pressed={alignment === value}
          disabled={alignDisabled}
          data-tip={t(label)}
          aria-label={t(label)}
          data-command={`picture.align-${value}`}
          onclick={() => actions.align(value)}><Icon kind={icon} /></button
        >
      {/each}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupArrange')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    {#key props.mainEditor}{#key props.documentKey}{#key imageKey}
          <div class="table-tool-row table-size-inputs">
            <label
              >{t('ribbonPicHeight')}<LengthInput
                value={props.formatState.imageHeightPx !== null
                  ? pxToTwips(props.formatState.imageHeightPx)
                  : null}
                min={PICTURE_TWIPS_MIN}
                max={PICTURE_TWIPS_MAX}
                ariaLabel={t('ribbonPicHeight')}
                command="picture.ribbonPicHeight"
                {disabled}
                onFocus={() => {
                  heightTarget = actions.capture()
                }}
                onCommit={(value) => size('h', value)}
              /></label
            >
            <label
              >{t('ribbonPicWidth')}<LengthInput
                value={props.formatState.imageWidthPx !== null
                  ? pxToTwips(props.formatState.imageWidthPx)
                  : null}
                min={PICTURE_TWIPS_MIN}
                max={PICTURE_TWIPS_MAX}
                ariaLabel={t('ribbonPicWidth')}
                command="picture.ribbonPicWidth"
                {disabled}
                onFocus={() => {
                  widthTarget = actions.capture()
                }}
                onCommit={(value) => size('w', value)}
              /></label
            >
          </div>
        {/key}{/key}{/key}
    <div class="table-tool-row">
      <label class="table-tool-check"
        ><input
          type="checkbox"
          data-command="picture.ribbonLockAspectRatio"
          aria-label={t('ribbonLockAspectRatio')}
          bind:checked={lockAspect}
          {disabled}
        />{t('ribbonLockAspectRatio')}</label
      >
      <button
        data-tip={t('ribbonResetSizeTip')}
        data-command="picture.ribbonResetSize"
        aria-label={t('ribbonResetSize')}
        disabled={disabled || resetting}
        onclick={reset}>{t('ribbonResetSize')}</button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupSize')}</div>
  </div>
</div>
