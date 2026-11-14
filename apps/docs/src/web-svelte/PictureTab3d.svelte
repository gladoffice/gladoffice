<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
  import type { Model3dCommand } from '../renderer/picture-tab-actions'
  import Icon from './PictureTabIcon.svelte'

  /**
   * The Picture tab's 3D model group (docs/spec/docs-model3d.md, Editor), shown for a 3D
   * picture and loaded with the first one selected (Laziness and budgets).
   */
  let {
    disabled,
    t,
    with3d,
    canEditInTab,
    onCommand,
  }: {
    disabled: boolean
    t: (key: StringKey) => string
    /** the 3D switch (scene3d.md, Feature switch): Replace model and Edit in 3D editor */
    with3d: boolean
    /** Edit in 3D editor: only with linked tabs */
    canEditInTab: boolean
    onCommand: (command: Model3dCommand) => void
  } = $props()
  const views = [
    ['front', 'ribbon3dFront'],
    ['left', 'ribbon3dLeft'],
    ['top', 'ribbon3dTop'],
    ['threeQuarter', 'ribbon3dThreeQuarter'],
  ] as const
</script>

<div class="ribbon-group" data-testid="docs-picture-3d">
  <div class="ribbon-group-items">
    <button class="rb-big" {disabled} onclick={() => onCommand('turn')}>
      <span class="rb-big-icon"><Icon kind="Turn" size={28} /></span><span>{t('ribbon3dTurn')}</span
      >
    </button>
    <div class="rb-col">
      <button class="rb-small" {disabled} onclick={() => onCommand('reset')}
        ><Icon kind="Cube" size={18} /><span>{t('ribbon3dResetView')}</span></button
      >
      {#each views.slice(0, 2) as [view, label] (view)}
        <button class="rb-small" {disabled} onclick={() => onCommand(view)}
          ><span>{t(label)}</span></button
        >
      {/each}
    </div>
    <div class="rb-col">
      {#each views.slice(2) as [view, label] (view)}
        <button class="rb-small" {disabled} onclick={() => onCommand(view)}
          ><span>{t(label)}</span></button
        >
      {/each}
    </div>
    {#if with3d}
      <div class="rb-col">
        <button class="rb-small" {disabled} onclick={() => onCommand('replace')}
          ><Icon kind="ReplacePicture" size={18} /><span>{t('ribbon3dReplace')}</span></button
        >
        {#if canEditInTab}
          <button class="rb-small" {disabled} onclick={() => onCommand('edit')}
            ><Icon kind="Cube" size={18} /><span>{t('ribbon3dEdit')}</span></button
          >
        {/if}
      </div>
    {/if}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroup3dModel')}</div>
</div>
<div class="ribbon-sep"></div>
