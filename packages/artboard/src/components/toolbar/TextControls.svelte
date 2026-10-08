<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    Bold,
    CaseUpper,
    Italic,
    List,
    ListOrdered,
    Minus,
    Plus,
    Strikethrough,
    TextAlignCenter,
    TextAlignEnd,
    TextAlignJustify,
    TextAlignStart,
    Underline,
    UnfoldVertical,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, TextAlign, TextElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import FontPickerPopover from '../pickers/FontPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import SliderRow from './SliderRow.svelte'

  let { els, ids }: { els: TextElement[]; ids: string[] } = $props()

  const ALIGN_ORDER: TextAlign[] = ['left', 'center', 'right', 'justify']
  const ALIGN_ICONS = {
    left: TextAlignStart,
    center: TextAlignCenter,
    right: TextAlignEnd,
    justify: TextAlignJustify,
  }

  const tx = $derived(els[0])
  const bold = $derived(tx.fontWeight >= 600)
  const uppercase = $derived(tx.textTransform === 'uppercase')

  const update = (fn: (el: TextElement) => void, transient = false) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type === 'text') fn(el)
      },
      { transient },
    )
  const set = (patch: Partial<TextElement>) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>)
</script>

<FontPickerPopover value={tx.fontFamily} onChange={(family) => set({ fontFamily: family })} />

<div class="flex shrink-0 items-center gap-0.5">
  <IconBtn
    label={t('Decrease font size')}
    onclick={() => update((el) => (el.fontSize = Math.min(800, Math.max(4, el.fontSize - 2))))}
  >
    <Icon icon={Minus} size={14} />
  </IconBtn>
  <NumberField
    label=""
    value={tx.fontSize}
    min={4}
    max={800}
    width={32}
    onCommit={(v) => set({ fontSize: v })}
  />
  <IconBtn
    label={t('Increase font size')}
    onclick={() => update((el) => (el.fontSize = Math.min(800, Math.max(4, el.fontSize + 2))))}
  >
    <Icon icon={Plus} size={14} />
  </IconBtn>
</div>

<ColorPickerPopover
  label="Text color"
  value={tx.color}
  onChange={(fill) => {
    if (typeof fill === 'string') update((el) => (el.color = fill), true)
  }}
/>

<ToolbarDivider />

<IconBtn label={t('Bold')} active={bold} onclick={() => set({ fontWeight: bold ? 400 : 700 })}>
  <Icon icon={Bold} size={15} />
</IconBtn>
<IconBtn
  label={t('Italic')}
  active={tx.italic}
  onclick={() => update((el) => (el.italic = !el.italic))}
>
  <Icon icon={Italic} size={15} />
</IconBtn>
<IconBtn
  label={t('Underline')}
  active={tx.underline}
  onclick={() => update((el) => (el.underline = !el.underline))}
>
  <Icon icon={Underline} size={15} />
</IconBtn>
<IconBtn
  label={t('Strikethrough')}
  active={tx.strike}
  onclick={() => update((el) => (el.strike = !el.strike))}
>
  <Icon icon={Strikethrough} size={15} />
</IconBtn>

<IconBtn
  label="{t('Text align')}: {t(tx.align)} {t('(click to cycle)')}"
  onclick={() =>
    set({ align: ALIGN_ORDER[(ALIGN_ORDER.indexOf(tx.align) + 1) % ALIGN_ORDER.length] })}
>
  <Icon icon={ALIGN_ICONS[tx.align]} size={15} />
</IconBtn>

<Popover width={236}>
  {#snippet trigger(open)}
    <IconBtn label={t('Line height & letter spacing')} active={open}>
      <Icon icon={UnfoldVertical} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="p-3">
      <SliderRow
        label={t('Line height')}
        display={tx.lineHeight.toFixed(2)}
        value={tx.lineHeight}
        min={0.7}
        max={3}
        step={0.05}
        onChange={(v) => update((el) => (el.lineHeight = v), true)}
      />
      <SliderRow
        label={t('Letter spacing')}
        display="{tx.letterSpacing.toFixed(3)}em"
        value={tx.letterSpacing}
        min={-0.05}
        max={0.5}
        step={0.005}
        onChange={(v) => update((el) => (el.letterSpacing = v), true)}
      />
    </div>
  {/snippet}
</Popover>

<IconBtn
  label={t('Uppercase')}
  active={uppercase}
  onclick={() => set({ textTransform: uppercase ? 'none' : 'uppercase' })}
>
  <Icon icon={CaseUpper} size={16} />
</IconBtn>
<IconBtn
  label={t('Bulleted list')}
  active={tx.listStyle === 'bullet'}
  onclick={() => set({ listStyle: tx.listStyle === 'bullet' ? 'none' : 'bullet' })}
>
  <Icon icon={List} size={15} />
</IconBtn>
<IconBtn
  label={t('Numbered list')}
  active={tx.listStyle === 'number'}
  onclick={() => set({ listStyle: tx.listStyle === 'number' ? 'none' : 'number' })}
>
  <Icon icon={ListOrdered} size={15} />
</IconBtn>

<ToolbarDivider />
<EffectsPopover {els} />
