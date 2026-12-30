<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { onMount } from 'svelte'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { bulletPresetLevels } from '../renderer/list-presets'
  import {
    BULLET_SYMBOLS,
    JC_OPTIONS,
    markerExtras,
    type BulletPicture,
    type DefineBulletDialogProps,
  } from '../renderer/list-dialog-model'
  import Frame from './ListDialogFrame.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import MarkerFontFields from './ListMarkerFontFields.svelte'
  import LevelPreview from './ListLevelPreview.svelte'
  import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
  import { toBase64 } from '@gladoffice/platform/base64'
  let {
    ilvl = 0,
    editor,
    canEdit = true,
    returnFocus,
    onApply,
    onClose,
    lang,
  }: DefineBulletDialogProps & { lang: Lang } = $props()
  let level = $state<CustomNumberingLevel>({
    numFmt: 'bullet',
    lvlText: '•',
    indentLeft: 720,
    hanging: 360,
    lvlJc: 'left',
  })
  let picture = $state<BulletPicture | null>(null)
  let tab = $state<'symbol' | 'picture'>('symbol')
  let reading = $state(false)
  let request = 0
  let disposed = false
  onMount(() => () => {
    disposed = true
    request++
  })
  const t = (key: StringKey) => translate(lang, key)
  const patch = (next: Partial<CustomNumberingLevel>) => {
    level = { ...level, ...next }
  }
  function chooseTab(next: 'symbol' | 'picture') {
    request++
    reading = false
    tab = next
  }
  async function onFile(event: Event, isCurrent: () => boolean) {
    const id = ++request
    const file = (event.currentTarget as HTMLInputElement).files?.[0]
    reading = false
    if (!file || !isCurrent()) return
    const mime = file.type
    if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/gif') return
    reading = true
    try {
      const bytes = stripPictureMetadata(new Uint8Array(await file.arrayBuffer()))
      if (disposed || id !== request || !isCurrent()) return
      picture = { base64: toBase64(bytes), mime }
    } catch {
      // A failed local read keeps the previous picture draft intact.
    } finally {
      if (!disposed && id === request) reading = false
    }
  }
</script>

<Frame
  command="dialog.define-bullet"
  title={t('ribbonDefineNewBullet')}
  class="list-bullet-dialog"
  {editor}
  {canEdit}
  {returnFocus}
  {onClose}
  {lang}
  okDisabled={tab === 'picture' && (picture === null || reading)}
  onApply={() =>
    onApply(
      bulletPresetLevels(level.lvlText, markerExtras(level), ilvl),
      tab === 'picture' ? picture : null,
    )}
>
  {#snippet children(allowed, isCurrent)}
    <div class="dlg-tabs" role="tablist" aria-label={t('ribbonDefineNewBullet')} {@attach tabList}>
      {#each ['symbol', 'picture'] as key (key)}
        <button
          type="button"
          role="tab"
          aria-selected={tab === key}
          class:active={tab === key}
          onclick={() => chooseTab(key as 'symbol' | 'picture')}
          >{t(key === 'symbol' ? 'ribbonBulletSymbol' : 'ribbonBulletPicture')}</button
        >
      {/each}
    </div>
    {#if tab === 'symbol'}
      <div class="list-dialog-symbols" role="listbox" aria-label={t('ribbonBulletCharacter')}>
        {#each [...BULLET_SYMBOLS] as ch (ch)}
          <button
            type="button"
            role="option"
            aria-selected={level.lvlText === ch}
            class:selected={level.lvlText === ch}
            style:font-family={level.font}
            onclick={() => patch({ lvlText: ch })}>{ch}</button
          >
        {/each}
      </div>
      <label class="fld list-dialog-num"
        ><span>{t('ribbonBulletCharacter')}</span><input
          value={level.lvlText}
          maxlength={2}
          oninput={(event) => {
            const glyph = [...event.currentTarget.value].slice(0, 1).join('') || '•'
            event.currentTarget.value = glyph
            patch({ lvlText: glyph })
          }}
        /></label
      >
      <MarkerFontFields {level} onChange={patch} {lang} canEdit={allowed} {editor} />
    {:else}
      <div class="list-dialog-picture">
        <label class="list-dialog-file"
          ><input
            type="file"
            accept="image/png,image/jpeg,image/gif"
            aria-label={t('ribbonChooseImage')}
            onchange={(event) => onFile(event, isCurrent)}
          /><span class="list-dialog-file-button">{t('ribbonChooseImage')}</span></label
        >
        {#if picture}<span class="list-dialog-hint">{t('ribbonPictureBulletChosen')}</span>{/if}
      </div>
    {/if}
    <label class="fld"
      ><span>{t('ribbonListAlignment')}</span><Dropdown
        value={level.lvlJc ?? 'left'}
        ariaLabel={t('ribbonListAlignment')}
        options={JC_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        onPick={(lvlJc) => patch({ lvlJc: lvlJc as CustomNumberingLevel['lvlJc'] })}
      /></label
    >
    <LevelPreview
      levels={[level]}
      picSrc={tab === 'picture' && picture
        ? `data:${picture.mime};base64,${picture.base64}`
        : undefined}
      {lang}
    />
  {/snippet}
</Frame>

<style>
  @media (max-width: 639px) {
    .list-dialog-symbols {
      grid-template-columns: repeat(auto-fit, minmax(28px, 1fr));
    }
    .fld {
      min-width: 0;
      flex-wrap: wrap;
      gap: 6px;
    }
    .fld > span:first-child {
      flex: 1 1 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .fld > input,
    .fld > :global(.gs-dd) {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      max-width: 100%;
    }
    .list-dialog-picture {
      min-width: 0;
      flex-wrap: wrap;
    }
  }
</style>
