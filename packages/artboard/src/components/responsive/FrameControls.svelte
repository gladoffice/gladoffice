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
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
  import { parseBoxLength } from '../../utils/fontSteps'

  let { group }: { group: GroupElement } = $props()

  const frame = $derived(!!group.autoLayout)
  const ground = $derived(groundOf(group))
  const radius = $derived(ground ? cornerRadiusOf(ground) : null)
  const border = $derived(ground ? borderOf(ground) : null)
  const kept = $derived(keepsItsGroup(group.id))
  const desktop = $derived(preview.bp === 'desktop')
</script>

<span class="kind-badge" data-selection-kind={frame ? 'layout-frame' : 'group'}
  >{frame ? t('Layout frame') : t('Group')}</span
>

{#if frame && ground}
  <span class="frame-background" data-frame-background>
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
      <IconBtn
        label={t('Replace image')}
        data-command="responsive.frame.Replace image"
        onclick={() => void pickAndFillImage(ground.id)}
      >
        <Icon icon={ImageUp} size={15} />
      </IconBtn>
    {/if}
    {#if radius !== null}
      <NumberField
        label={t('Radius')}
        command="responsive.frame.Radius"
        value={radius}
        min={0}
        max={500}
        parse={(text) => parseBoxLength(text, false)}
        width={28}
        onCommit={(v) => editGround(group.id, (g) => setCornerRadius(g, v))}
      />
    {/if}
    {#if border}
      <Popover width={220}>
        {#snippet trigger(open)}
          <IconBtn label={t('Border')} data-command="responsive.frame.Border" active={open}>
            <Icon icon={Brush} size={15} />
          </IconBtn>
        {/snippet}
        {#snippet children()}
          <div class="frame-border" data-frame-border>
            <div class="field">
              <span class="field-label">{t('Color')}</span>
              <ColorPickerPopover
                label="Border color"
                value={border.color}
                onChange={(fill) =>
                  typeof fill === 'string' &&
                  editGround(group.id, (g) => setBorder(g, { color: fill }), { transient: true })}
              />
            </div>
            <div class="field">
              <span class="field-label">{t('Width')}</span>
              <NumberField
                ariaLabel={t('Width')}
                value={border.width}
                min={0}
                max={60}
                width={40}
                unit="px"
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
    data-command="responsive.frame.Remove auto layout"
    class="{GHOST_BTN} remove-auto-layout"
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
    data-command="responsive.frame.Add auto layout"
    class={GHOST_BTN}
    title={t('Lays out the group as a row or a column (⇧A)')}
    onclick={() => toggleAutoLayout(group.id, true)}
  >
    {t('Add auto layout')}
  </button>
{/if}

<style>
  .kind-badge {
    flex-shrink: 0;
    border-radius: 0.375rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
  }

  .frame-background {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
  }

  .frame-border {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.75rem;
  }

  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .field-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .remove-auto-layout:disabled:hover {
      background-color: transparent;
    }
  }
</style>
