<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { closeMenuOnEscape } from '../renderer/ribbon-focus'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import type { HfAction, HeaderFooterToolsProps } from '../renderer/header-footer-ui'
  import Icon from './HeaderFooterIcon.svelte'
  import InsertIcon from './InsertIcon.svelte'
  import LengthInput from './LengthInput.svelte'
  let {
    lang,
    info,
    dropdown,
    setDropdown,
    onAction,
    canEdit = true,
  }: HeaderFooterToolsProps = $props()
  const t = (key: StringKey) => translate(lang, key)
  const other = $derived(info.kind === 'header' ? 'footer' : 'header')
  const positions = [
    ['ribbonPnTopLeft', 'header', 'left'],
    ['ribbonPnTopCenter', 'header', 'center'],
    ['ribbonPnTopRight', 'header', 'right'],
    ['ribbonPnBottomLeft', 'footer', 'left'],
    ['ribbonPnBottomCenter', 'footer', 'center'],
    ['ribbonPnBottomRight', 'footer', 'right'],
  ] as const
  function toggle(key: string) {
    if (canEdit) setDropdown((previous) => (previous === key ? null : key))
  }
  function act(action: HfAction) {
    if (!canEdit && action.type !== 'close') return
    if (action.type === 'linkToPrevious' && info.linked === null) return
    setDropdown(() => null)
    onAction(action)
  }
  function distance(kind: 'header' | 'footer', twips: number | null) {
    if (canEdit) onAction({ type: 'distance', kind, twips: twips ?? 0 })
  }
  const keydown = (event: KeyboardEvent) =>
    closeMenuOnEscape(
      event,
      !!dropdown?.startsWith('hf-'),
      () => setDropdown(() => null),
      (event.target as Element | null)
        ?.closest('.rb-split-wrap')
        ?.querySelector<HTMLButtonElement>(':scope > button'),
    )
</script>

<div
  class="hf-ribbon-body"
  role="toolbar"
  tabindex="-1"
  aria-label={t('ribbonGroupHeaderFooter')}
  onkeydown={keydown}
>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {#each ['header', 'footer'] as kind}
        <div class="rb-split-wrap">
          <button
            class="rb-big"
            class:active={info.kind === kind}
            disabled={!canEdit}
            data-tip={t(kind === 'header' ? 'ribbonHeaderTip' : 'ribbonFooterTip')}
            aria-haspopup="true"
            aria-expanded={dropdown === `hf-${kind}`}
            data-opens={`hf.${kind}`}
            data-command={`hf.${kind}`}
            aria-label={t(kind === 'header' ? 'ribbonHeader' : 'ribbonFooter')}
            onclick={() => toggle(`hf-${kind}`)}
          >
            <span class="rb-big-icon"
              ><Icon name={kind === 'header' ? 'header' : 'footer'} size={28} /><Icon
                name="caret"
              /></span
            >
            <span>{t(kind === 'header' ? 'ribbonHeader' : 'ribbonFooter')}</span>
          </button>
          {#if dropdown === `hf-${kind}`}
            <div data-rb-panel="" class="layout-menu">
              <button
                disabled={!canEdit}
                data-command="hf.edit"
                data-value={kind}
                onclick={() => act({ type: 'edit', kind: kind === 'header' ? 'header' : 'footer' })}
                >{t(kind === 'header' ? 'ribbonHfEditHeader' : 'ribbonHfEditFooter')}</button
              >
              <button
                disabled={!canEdit}
                data-command="hf.remove"
                data-value={kind}
                onclick={() =>
                  act({ type: 'remove', kind: kind === 'header' ? 'header' : 'footer' })}
                >{t(kind === 'header' ? 'ribbonHfRemoveHeader' : 'ribbonHfRemoveFooter')}</button
              >
            </div>
          {/if}
        </div>
      {/each}
      <div class="rb-split-wrap">
        <button
          class="rb-big"
          disabled={!canEdit}
          data-tip={t('ribbonPageNumber')}
          aria-haspopup="true"
          aria-expanded={dropdown === 'hf-pagenum'}
          data-opens="hf.pageNumber"
          data-command="hf.pageNumber"
          onclick={() => toggle('hf-pagenum')}
        >
          <span class="rb-big-icon"><Icon name="pageNumber" size={28} /><Icon name="caret" /></span
          ><span>{t('ribbonPageNumber')}</span>
        </button>
        {#if dropdown === 'hf-pagenum'}
          <div data-rb-panel="" class="layout-menu">
            {#each positions as [label, kind, align]}<button
                disabled={!canEdit}
                data-command="hf.pageNumber"
                data-value={label}
                onclick={() => act({ type: 'pageNumber', kind, align })}>{t(label)}</button
              >{/each}
            <button
              disabled={!canEdit}
              data-command="hf.pageNumberHere"
              onclick={() => act({ type: 'pageNumberHere' })}>{t('ribbonHfPnCurrent')}</button
            >
            <button
              disabled={!canEdit}
              data-command="hf.numPages"
              onclick={() => act({ type: 'numPages' })}>{t('ribbonHfNumPages')}</button
            >
            <button
              disabled={!canEdit}
              data-command="hf.pageNumberFormat"
              onclick={() => act({ type: 'pageNumberFormat' })}>{t('ribbonPnFormat')}</button
            >
            <button
              disabled={!canEdit}
              data-command="hf.removePageNumbers"
              onclick={() => act({ type: 'removePageNumbers' })}>{t('ribbonPnRemove')}</button
            >
          </div>
        {/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHeaderFooter')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        <button
          class="rb-big"
          disabled={!canEdit}
          data-tip={t('ribbonHfDateTimeTip')}
          aria-haspopup="true"
          aria-expanded={dropdown === 'hf-datetime'}
          data-command="hf.datetime"
          aria-label={t('ribbonHfDateTime')}
          onclick={() => toggle('hf-datetime')}
        >
          <span class="rb-big-icon"><Icon name="clock" size={28} /><Icon name="caret" /></span><span
            >{t('ribbonHfDateTime')}</span
          >
        </button>
        {#if dropdown === 'hf-datetime'}<div data-rb-panel="" class="layout-menu">
            <button
              disabled={!canEdit}
              data-command="hf.field"
              data-value="DATE"
              onclick={() => act({ type: 'field', instr: 'DATE' })}>{t('ribbonHfDate')}</button
            >
            <button
              disabled={!canEdit}
              data-command="hf.field"
              data-value="TIME"
              onclick={() => act({ type: 'field', instr: 'TIME' })}>{t('ribbonHfTime')}</button
            >
          </div>{/if}
      </div>
      <button
        class="rb-big"
        disabled={!canEdit}
        data-tip={t('ribbonPictureTip')}
        data-command="hf.picture"
        onclick={() => act({ type: 'picture' })}
      >
        <span class="rb-big-icon"><InsertIcon kind="Picture" /></span><span
          >{t('ribbonPicture')}</span
        >
      </button>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHfInsert')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <button
        class="rb-big"
        disabled={!canEdit}
        data-tip={t(other === 'header' ? 'ribbonHfGoToHeader' : 'ribbonHfGoToFooter')}
        data-command="hf.goto"
        onclick={() => act({ type: 'goto', kind: other })}
      >
        <span class="rb-big-icon"><Icon name={other} size={28} /></span><span
          >{t(other === 'header' ? 'ribbonHfGoToHeader' : 'ribbonHfGoToFooter')}</span
        >
      </button>
      <div class="rb-col">
        <button
          class="rb-small"
          class:active={!!info.linked}
          disabled={!canEdit || info.linked === null}
          data-tip={t('ribbonHfLinkPrevTip')}
          aria-pressed={!!info.linked}
          data-command="hf.linkToPrevious"
          aria-label={t('ribbonHfLinkPrev')}
          onclick={() => act({ type: 'linkToPrevious', on: !info.linked })}
          ><Icon name={info.linked ? 'checked' : 'checkbox'} />{t('ribbonHfLinkPrev')}</button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHfNavigation')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-col">
        <button
          class="rb-small"
          class:active={info.titlePg}
          disabled={!canEdit}
          data-tip={t('ribbonDiffFirstPageTip')}
          aria-pressed={info.titlePg}
          data-command="hf.titlePg"
          aria-label={t('ribbonDiffFirstPage')}
          onclick={() => act({ type: 'titlePg', on: !info.titlePg })}
          ><Icon name={info.titlePg ? 'checked' : 'checkbox'} />{t('ribbonDiffFirstPage')}</button
        >
        <button
          class="rb-small"
          class:active={info.evenOddHf}
          disabled={!canEdit}
          data-tip={t('ribbonDiffOddEvenTip')}
          aria-pressed={info.evenOddHf}
          data-command="hf.evenOddHf"
          aria-label={t('ribbonDiffOddEven')}
          onclick={() => act({ type: 'evenOddHf', on: !info.evenOddHf })}
          ><Icon name={info.evenOddHf ? 'checked' : 'checkbox'} />{t('ribbonDiffOddEven')}</button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHfOptions')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-col hf-distances">
        {#each ['header', 'footer'] as kind}
          {@const label = t(
            kind === 'header' ? 'ribbonHfHeaderFromTop' : 'ribbonHfFooterFromBottom',
          )}
          <label class="layout-num hf-distance" data-tip={label}
            ><span>{label}</span>
            <LengthInput
              value={kind === 'header' ? info.headerDistTwips : info.footerDistTwips}
              min={0}
              max={31680}
              ariaLabel={label}
              command={`hf.distance-${kind}`}
              disabled={!canEdit}
              onCommit={(next) => distance(kind === 'header' ? 'header' : 'footer', next)}
              onEnter={(event) => (event.currentTarget as HTMLInputElement).blur()}
            />
          </label>
        {/each}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHfPosition')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <button
        class="rb-big hf-close"
        data-tip={t('ribbonHfCloseTip')}
        data-command="hf.close"
        aria-label={t('ribbonHfClose')}
        onclick={() => act({ type: 'close' })}
        ><span class="rb-big-icon"><Icon name="close" size={28} /></span><span
          >{t('ribbonHfClose')}</span
        ></button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHfClose')}</div>
  </div>
</div>
