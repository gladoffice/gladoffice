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

  let props: PictureTabProps & { lang: Lang } = $props()
  const actions = createPictureTabActions(() => props)
  const ribbonState = createPageRibbonState(
    () => props.mainEditor,
    () => props.canEdit,
  )
  const t = (key: StringKey) => translate(props.lang, key)
  const imageKey = $derived(props.formatState.imageKey)
  const disabled = $derived.by(() => {
    void ribbonState.revision
    return !actions.canEdit()
  })
  // a 3D picture's poster is drawn again from its model: picture edits would not last
  const model3d = $derived(props.formatState.imageModel3d)
  const pictureDisabled = $derived(disabled || model3d)
  const views = [
    ['front', 'ribbon3dFront'],
    ['left', 'ribbon3dLeft'],
    ['top', 'ribbon3dTop'],
    ['threeQuarter', 'ribbon3dThreeQuarter'],
  ] as const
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
    void props.mainEditor
    void props.documentKey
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
    if (actions.canEdit()) props.onOpenPictureDialog(kind)
  }
  function replace() {
    if (actions.canEdit()) void props.onReplacePicture()
  }
  async function reset() {
    if (resetting || !actions.canEdit()) return
    const owner = props.mainEditor
    const documentKey = props.documentKey
    const selected = imageKey
    // Leave the size field before decoding so its committed value can refresh.
    owner.view.focus()
    if (
      props.mainEditor !== owner ||
      props.documentKey !== documentKey ||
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
    <div class="ribbon-group" data-testid="docs-picture-3d">
      <div class="ribbon-group-items">
        <button class="rb-big" {disabled} onclick={() => model3dCommand('turn')}>
          <span class="rb-big-icon"><Icon kind="Turn" size={28} /></span><span
            >{t('ribbon3dTurn')}</span
          >
        </button>
        <div class="rb-col">
          <button class="rb-small" {disabled} onclick={() => model3dCommand('reset')}
            ><Icon kind="Cube" size={18} /><span>{t('ribbon3dResetView')}</span></button
          >
          {#each views.slice(0, 2) as [view, label] (view)}
            <button class="rb-small" {disabled} onclick={() => model3dCommand(view)}
              ><span>{t(label)}</span></button
            >
          {/each}
        </div>
        <div class="rb-col">
          {#each views.slice(2) as [view, label] (view)}
            <button class="rb-small" {disabled} onclick={() => model3dCommand(view)}
              ><span>{t(label)}</span></button
            >
          {/each}
        </div>
        <div class="rb-col">
          <button class="rb-small" {disabled} onclick={() => model3dCommand('replace')}
            ><Icon kind="ReplacePicture" size={18} /><span>{t('ribbon3dReplace')}</span></button
          >
          {#if props.canEditModel3dInTab}
            <button class="rb-small" {disabled} onclick={() => model3dCommand('edit')}
              ><Icon kind="Cube" size={18} /><span>{t('ribbon3dEdit')}</span></button
            >
          {/if}
        </div>
      </div>
      <div class="ribbon-group-label">{t('ribbonGroup3dModel')}</div>
    </div>
    <div class="ribbon-sep"></div>
  {/if}
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <button
        class="rb-big"
        disabled={pictureDisabled}
        data-tip={t('ribbonRemoveBg')}
        onclick={() => open('cutout')}
      >
        <span class="rb-big-icon"><Icon kind="RemoveBg" size={28} /></span><span
          >{t('ribbonRemoveBg')}</span
        >
      </button>
      <button
        class="rb-big"
        disabled={pictureDisabled}
        data-tip={t('ribbonCropTip')}
        onclick={() => open('crop')}
      >
        <span class="rb-big-icon"><Icon kind="Crop" size={28} /></span><span>{t('ribbonCrop')}</span
        >
      </button>
      <button
        class="rb-big"
        disabled={pictureDisabled}
        data-tip={t('ribbonReplacePictureTip')}
        onclick={replace}
      >
        <span class="rb-big-icon"><Icon kind="ReplacePicture" size={28} /></span><span
          >{t('ribbonReplacePicture')}</span
        >
      </button>
      <div class="rb-col">
        <button class="rb-small" disabled={pictureDisabled} onclick={() => actions.rotate(90)}
          ><Icon kind="RotateRight" size={18} /><span>{t('ribbonRotateRight')}</span></button
        >
        <button class="rb-small" disabled={pictureDisabled} onclick={() => actions.rotate(-90)}
          ><Icon kind="RotateLeft" size={18} /><span>{t('ribbonRotateLeft')}</span></button
        >
      </div>
      <div class="rb-col">
        <button
          class="rb-small"
          class:active={props.formatState.imageFlipH}
          aria-pressed={props.formatState.imageFlipH}
          disabled={pictureDisabled}
          onclick={() => actions.flip('h')}
          ><Icon kind="FlipH" size={18} /><span>{t('ribbonFlipH')}</span></button
        >
        <button
          class="rb-small"
          class:active={props.formatState.imageFlipV}
          aria-pressed={props.formatState.imageFlipV}
          disabled={pictureDisabled}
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
          class:active={(props.formatState.imageAlign ?? 'left') === value}
          aria-pressed={(props.formatState.imageAlign ?? 'left') === value}
          {disabled}
          data-tip={t(label)}
          aria-label={t(label)}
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
                lang={props.lang}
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
                lang={props.lang}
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
        ><input type="checkbox" bind:checked={lockAspect} {disabled} />{t(
          'ribbonLockAspectRatio',
        )}</label
      >
      <button data-tip={t('ribbonResetSizeTip')} disabled={disabled || resetting} onclick={reset}
        >{t('ribbonResetSize')}</button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupSize')}</div>
  </div>
</div>
