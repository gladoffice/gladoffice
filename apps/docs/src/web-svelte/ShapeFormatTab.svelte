<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { isComposing } from '@gladoffice/ui/composing'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { closeMenuOnEscape } from '../renderer/ribbon-focus'
  import { onDestroy, onMount, tick } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    createShapeTabActions,
    SHAPE_ORDER_ITEMS,
    type ShapeTabProps,
    type ShapeTarget,
  } from '../renderer/shape-tab-actions'
  import { createPageRibbonState } from '../renderer/page-ribbon-state.svelte'
  import { WRAP_OPTIONS } from '../renderer/wrap-options'
  import Dropdown from './DialogDropdown.svelte'
  import Palette from './RibbonColorPalette.svelte'
  import Icon from './ShapeFormatIcon.svelte'

  let props: ShapeTabProps & { lang: Lang } = $props()
  const t = (key: StringKey) => translate(props.lang, key)
  const actions = createShapeTabActions(() => props)
  const ribbonState = createPageRibbonState(
    () => props.mainEditor,
    () => props.canEdit,
  )
  const disabled = $derived.by(() => {
    void ribbonState.revision
    return !actions.canEdit()
  })
  const fs = $derived(props.formatState)
  const active = $derived({
    bold: fs.sub ? fs.bold : fs.shapeTextBold,
    italic: fs.sub ? fs.italic : fs.shapeTextItalic,
    underline: fs.sub ? fs.underline : fs.shapeTextUnderline,
    color: fs.sub ? fs.textColor : fs.shapeTextColor,
    align: fs.sub ? fs.align : fs.shapeTextAlign,
  })
  type PaletteKind = 'fill' | 'borderColor' | 'color'
  type Menu = { kind: PaletteKind; target: ShapeTarget; trigger: HTMLButtonElement }
  let menu = $state.raw<Menu | null>(null)
  let root: HTMLDivElement
  let wrapTarget: ShapeTarget | undefined
  let alive = true
  const aligns = [
    ['left', 'AlignLeft', 'ribbonAlignLeftTip'],
    ['center', 'AlignCenter', 'ribbonAlignCenterTip'],
    ['right', 'AlignRight', 'ribbonAlignRightTip'],
    ['justify', 'AlignJustify', 'ribbonJustifyTip'],
  ] as const
  const marks = [
    ['bold', 'ribbonBoldTip'],
    ['italic', 'ribbonItalicTip'],
    ['underline', 'ribbonUnderlineTip'],
  ] as const
  $effect(() => {
    void ribbonState.revision
    if (menu && !menu.target.valid()) menu = null
  })
  onMount(() =>
    onPressOutside(
      () => root,
      () => (menu = null),
      { event: 'mousedown', doc: root.ownerDocument },
    ),
  )
  onDestroy(() => {
    alive = false
    menu = null
    actions.dispose()
  })
  function toggle(kind: PaletteKind, trigger: HTMLButtonElement) {
    if (disabled) return
    menu = menu?.kind === kind ? null : { kind, trigger, target: actions.capture() }
  }
  function pick(opened: Menu, value: string | null) {
    if (!alive || menu !== opened || !opened.target.valid()) return
    menu = null
    if (opened.kind === 'color') actions.color(value, opened.target)
    else actions.style(opened.kind, value, opened.target)
  }
  async function keydown(event: KeyboardEvent) {
    if (isComposing(event) || closeMenuOnEscape(event, !!menu, () => (menu = null), menu?.trigger))
      return
    if (disabled || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const target = event.target as HTMLElement
    if (
      target.closest('[role="grid"], [role="slider"]') ||
      target instanceof HTMLInputElement ||
      target.getAttribute('role') === 'combobox'
    )
      return
    const button = target.closest<HTMLButtonElement>('[data-shape-palette]')
    if (!menu && !button) return
    event.preventDefault()
    event.stopPropagation()
    if (!menu && button) toggle(button.dataset.shapePalette as PaletteKind, button)
    const opened = menu
    await tick()
    if (!alive || !opened || menu !== opened || !opened.target.valid()) return
    const items = [
      ...root.querySelectorAll<HTMLButtonElement>('.gcp-palette button:not(:disabled)'),
    ]
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowUp'
            ? index <= 0
              ? items.length - 1
              : index - 1
            : (index + 1) % items.length
    items[next]?.focus()
  }
</script>

{#snippet palette(kind: PaletteKind, current: string | null, none: StringKey)}
  {#if menu?.kind === kind}
    {@const opened = menu}
    <Palette
      {current}
      noneLabel={t(none)}
      lang={props.lang}
      canEdit={!disabled}
      onPick={(value) => pick(opened, value)}
    />
  {/if}
{/snippet}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="table-ribbon-body" data-testid="docs-shape-format" bind:this={root} onkeydown={keydown}>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {#each [['fill', 'ribbonShapeFill', 'ribbonShapeFillTip', 'Shading', 'ribbonNoFill'], ['borderColor', 'ribbonShapeOutline', 'ribbonShapeOutlineTip', 'BorderAll', 'ribbonNoOutline']] as [kind, label, tip, icon, none]}
        {#if kind !== 'fill' || !fs.shapePrst?.startsWith('line')}
          <div class="rb-split-wrap">
            <button
              class="rb-big"
              {disabled}
              aria-label={t(label as StringKey)}
              data-tip={t(tip as StringKey)}
              data-shape-palette={kind}
              data-command={`shape.${kind}`}
              aria-haspopup="true"
              aria-expanded={menu?.kind === kind}
              onclick={(event) => toggle(kind as PaletteKind, event.currentTarget)}
            >
              <span class="rb-big-icon"
                ><Icon kind={icon as 'Shading' | 'BorderAll'} /><span
                  class="rb-color-bar"
                  style:background={(kind === 'fill' ? fs.shapeFill : fs.shapeBorderColor)
                    ? `#${kind === 'fill' ? fs.shapeFill : fs.shapeBorderColor}`
                    : 'transparent'}
                ></span></span
              ><span>{t(label as StringKey)}</span>
            </button>
            {@render palette(
              kind as PaletteKind,
              kind === 'fill' ? fs.shapeFill : fs.shapeBorderColor,
              none as StringKey,
            )}
          </div>
        {/if}
      {/each}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupShapeStyles')}</div>
  </div>
  {#if fs.shapeHasText}
    <div class="ribbon-group">
      <div class="ribbon-group-items">
        <div class="rb-col">
          <div class="rb-row">
            {#each marks as [name, label]}
              <button
                class="rb-icon"
                class:active={active[name]}
                aria-pressed={active[name]}
                {disabled}
                aria-label={t(label)}
                data-tip={t(label)}
                data-command={`shape.${name}`}
                onclick={() => actions.toggleMark(name)}
              >
                {#if name === 'bold'}<b>B</b>{:else if name === 'italic'}<i>I</i>{:else}<u>U</u
                  >{/if}
              </button>
            {/each}
            <div class="rb-split-wrap">
              <button
                class="rb-icon rb-color-btn"
                {disabled}
                aria-label={t('ribbonFontColor')}
                data-tip={t('ribbonFontColor')}
                data-command="shape.ribbonFontColor"
                data-shape-palette="color"
                aria-haspopup="true"
                aria-expanded={menu?.kind === 'color'}
                onclick={(event) => toggle('color', event.currentTarget)}
                ><span class="rb-color-glyph rb-color-glyph-svg"
                  ><Icon kind="FontColorA" /><span
                    class="rb-color-bar"
                    style:background={active.color ? `#${active.color}` : 'transparent'}
                  ></span></span
                ></button
              >
              {@render palette('color', active.color, 'ribbonAutomatic')}
            </div>
          </div>
          <div class="rb-row">
            {#each aligns as [align, icon, label]}<button
                class="rb-icon"
                class:active={active.align === align}
                aria-pressed={active.align === align}
                {disabled}
                aria-label={t(label)}
                data-tip={t(label)}
                data-command={`shape.align-${align}`}
                onclick={() => actions.align(align)}><Icon kind={icon} /></button
              >{/each}
          </div>
        </div>
      </div>
      <div class="ribbon-group-label">{t('ribbonGroupText')}</div>
    </div>
  {/if}
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row rb-wrap-dd">
      {#key props.mainEditor}{#key props.documentKey}
          <Dropdown
            value={fs.imageWrap ?? ''}
            ariaLabel={t('ribbonWrapText')}
            command="shape.ribbonWrapText"
            {disabled}
            options={WRAP_OPTIONS.map((option) => ({
              value: option.value ?? '',
              label: t(option.labelKey),
            }))}
            onOpen={() => {
              menu = null
              wrapTarget = actions.capture()
            }}
            onPick={(value) => actions.wrap(value, wrapTarget)}
          />
        {/key}{/key}
    </div>
    <div class="table-tool-row">
      {#each SHAPE_ORDER_ITEMS as [label, icon], index}<button
          class="table-tool-button"
          {disabled}
          aria-label={t(label)}
          data-tip={t(label)}
          data-command={`shape.${label}`}
          onclick={() => actions.order(index)}><Icon kind={icon} size={17} /></button
        >{/each}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupArrange')}</div>
  </div>
</div>
