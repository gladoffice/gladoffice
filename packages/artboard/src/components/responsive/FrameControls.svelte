<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * A selected group in the context toolbar (docs/spec/editors.md, Auto layout and
   * breakpoints › Layout frames): its kind, a layout frame's background (its ground's fill,
   * corner radius and border, written to the ground) and turning auto layout on or off.
   */
  import { Brush, ImageUp } from 'lucide'
  import type { GroupElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import { GHOST_BTN } from '../toolbar/shared'
  import { pickAndFillImage } from '../canvas/placeholders'
  import { setShapeFill } from '../../utils/fills'
  import { borderOf, cornerRadiusOf, groundOf, setBorder, setCornerRadius } from './frame'
  import { editGround, keepsItsGroup, removeAutoLayout, toggleAutoLayout } from './actions'
  import { preview } from './preview.svelte'

  let { group }: { group: GroupElement } = $props()

  const frame = $derived(!!group.autoLayout)
  const ground = $derived(groundOf(group))
  const radius = $derived(ground ? cornerRadiusOf(ground) : null)
  const border = $derived(ground ? borderOf(ground) : null)
  const kept = $derived(keepsItsGroup(group.id))
  const desktop = $derived(preview.bp === 'desktop')
</script>

<span
  class="shrink-0 rounded-md bg-ink-100 px-2 py-1 text-xs font-semibold text-ink-600"
  data-selection-kind={frame ? 'layout-frame' : 'group'}
  >{frame ? t('Layout frame') : t('Group')}</span
>

{#if frame && ground}
  <span class="flex shrink-0 items-center gap-1.5" data-frame-background>
    {#if ground.type === 'shape'}
      <ColorPickerPopover
        label="Fill color"
        allowGradient
        value={ground.fill}
        onChange={(fill) =>
          editGround(
            group.id,
            (g) => {
              if (g.type === 'shape') setShapeFill(g, fill)
            },
            { transient: true },
          )}
      />
    {:else}
      <IconBtn label={t('Replace image')} onclick={() => void pickAndFillImage(ground.id)}>
        <Icon icon={ImageUp} size={15} />
      </IconBtn>
    {/if}
    {#if radius !== null}
      <NumberField
        label={t('Radius')}
        value={radius}
        min={0}
        max={500}
        width={36}
        onCommit={(v) => editGround(group.id, (g) => setCornerRadius(g, v))}
      />
    {/if}
    {#if border}
      <Popover width={220}>
        {#snippet trigger(open)}
          <IconBtn label={t('Border')} active={open}>
            <Icon icon={Brush} size={15} />
          </IconBtn>
        {/snippet}
        {#snippet children()}
          <div class="flex flex-col gap-2.5 p-3" data-frame-border>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-ink-500">{t('Color')}</span>
              <ColorPickerPopover
                label="Border color"
                value={border.color}
                onChange={(fill) =>
                  typeof fill === 'string' &&
                  editGround(group.id, (g) => setBorder(g, { color: fill }), { transient: true })}
              />
            </div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-ink-500">{t('Width')}</span>
              <NumberField
                value={border.width}
                min={0}
                max={60}
                width={40}
                suffix="px"
                onCommit={(v) => editGround(group.id, (g) => setBorder(g, { width: v }))}
              />
            </div>
          </div>
        {/snippet}
      </Popover>
    {/if}
  </span>
  <ToolbarDivider />
{/if}

{#if frame}
  <button
    type="button"
    data-remove-auto-layout
    class="{GHOST_BTN} disabled:opacity-50 disabled:hover:bg-transparent"
    disabled={kept || !desktop}
    title={kept
      ? t('A menu or an accordion keeps its group and auto layout')
      : !desktop
        ? t('Turn auto layout on or off at the design width.')
        : t('Removes auto layout; every element stays where it is')}
    onclick={() => removeAutoLayout(group.id)}
  >
    {t('Remove auto layout')}
  </button>
{:else if preview.offered && desktop}
  <button
    type="button"
    data-add-auto-layout
    class={GHOST_BTN}
    title={t('Lays out the group as a row or a column (Shift+A)')}
    onclick={() => toggleAutoLayout(group.id, true)}
  >
    {t('Add auto layout')}
  </button>
{/if}
