<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Brush, PaintRoller, Shapes } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, ShapeElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import FlipButtons from './FlipButtons.svelte'
  import PictureFillPopover from './PictureFillPopover.svelte'
  import ShapeGrid from '../pickers/ShapeGrid.svelte'
  import { isLayeredKind, LINE_KINDS, lineKindValue, setLineKind, STROKE_STYLES } from './shared'
  import { designScale } from '../actions'
  import { fillToCss, setShapeFill } from '../../utils/fills'
  import { themeOf } from '../../utils/theme'
  import {
    applyShapeLook,
    SHAPE_STYLES,
    shapeStyle,
    STYLE_SLOTS,
    type ShapeStyleId,
  } from '../../utils/shapeStyles'

  let { els, ids }: { els: ShapeElement[]; ids: string[] } = $props()
  const uid = $props.id()

  const s = $derived(els[0])
  const set = (patch: Partial<ShapeElement>, transient = false) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>, { transient })
  /** PowerPoint's Compound type, Cap type and Join type (single, flat, round when absent) */
  const OUTLINE = [
    {
      key: 'strokeCompound',
      label: 'Compound type',
      options: [
        { value: '', label: 'Single' },
        { value: 'dbl', label: 'Double' },
        { value: 'thickThin', label: 'Thick thin' },
        { value: 'thinThick', label: 'Thin thick' },
        { value: 'tri', label: 'Triple' },
      ],
    },
    {
      key: 'strokeCap',
      label: 'Cap type',
      options: [
        { value: '', label: 'Flat' },
        { value: 'round', label: 'Round' },
        { value: 'square', label: 'Square' },
      ],
    },
    {
      key: 'strokeJoin',
      label: 'Join type',
      options: [
        { value: '', label: 'Round' },
        { value: 'bevel', label: 'Bevel' },
        { value: 'miter', label: 'Miter' },
      ],
    },
  ] as const
  /** PowerPoint's Shape Styles in the deck's theme colours */
  const theme = $derived(themeOf(editor.doc))
  const STYLE_NAMES: Record<ShapeStyleId, string> = {
    outline: 'Colored outline',
    fill: 'Colored fill',
    'fill-light-outline': 'Colored fill, light outline',
    subtle: 'Subtle effect',
    moderate: 'Moderate effect',
    intense: 'Intense effect',
    dashed: 'Dashed outline',
  }
  function applyStyle(style: ShapeStyleId, slot: (typeof STYLE_SLOTS)[number]) {
    const look = shapeStyle(style, slot, theme, designScale())
    editor.updateElements(ids, (el) => {
      if (el.type === 'shape') applyShapeLook(el, look)
    })
  }

  function setOutline(key: (typeof OUTLINE)[number]['key'], value: string) {
    editor.updateElements(ids, (el) => {
      if (el.type !== 'shape') return
      if (value) (el as unknown as Record<string, string>)[key] = value
      else delete el[key]
    })
  }
</script>

<Popover width={240}>
  {#snippet trigger(open)}
    <IconBtn
      data-toolbar-change-shape
      data-command="toolbar.shape.Change shape"
      label={t('Change shape')}
      active={open}
    >
      <Icon icon={Shapes} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="shapes" data-change-shape>
      <ShapeGrid
        current={s.shapeId}
        onPick={(shapeId) => {
          editor.updateElements(ids, (el) => {
            if (el.type !== 'shape') return
            // another shape's yellow handles start from its own defaults
            if (el.shapeId !== shapeId) delete el.adjust
            el.shapeId = shapeId
            // an imported outline gives way to the chosen shape
            delete el.path
            delete el.fillRule
          })
          close()
        }}
      />
    </div>
  {/snippet}
</Popover>
<ColorPickerPopover
  label="Fill color"
  allowGradient
  value={s.fill}
  onChange={(fill) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type === 'shape') setShapeFill(el, fill)
      },
      { transient: true },
    )}
  pattern={s.fillPattern ?? null}
  onPattern={(pattern) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type !== 'shape') return
        // a pattern replaces a picture fill; the fill keeps its foreground
        if (pattern) {
          el.fillPattern = { ...pattern }
          el.fill = pattern.fg
          delete el.fillImage
          delete el.fillSketch
        } else delete el.fillPattern
      },
      { transient: true },
    )}
  texture={s.fillImage?.texture ? s.fillImage : null}
  onTexture={(image, transient) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type !== 'shape') return
        // a texture replaces a pattern, picture or hand-drawn fill; the fill stays the colour under it
        delete el.fillPattern
        delete el.fillSketch
        if (image) el.fillImage = image
        else delete el.fillImage
      },
      { transient },
    )}
  sketch={s.fillSketch ?? null}
  onSketch={(sketch, transient) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type !== 'shape') return
        // a hand-drawn fill replaces a pattern or picture fill; the fill stays its colour
        if (sketch) {
          el.fillSketch = { ...sketch }
          delete el.fillPattern
          delete el.fillImage
        } else delete el.fillSketch
      },
      { transient },
    )}
/>
<PictureFillPopover {els} {ids} />
<Popover width={264}>
  {#snippet trigger(open)}
    <IconBtn label={t('Shape styles')} data-command="toolbar.shape.Shape styles" active={open}>
      <Icon icon={PaintRoller} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="styles" data-shape-styles>
      {#each SHAPE_STYLES as style (style)}
        {#each STYLE_SLOTS as slot (slot)}
          {@const look = shapeStyle(style, slot, theme)}
          <button
            type="button"
            data-shape-style="{style}-{slot}"
            title={t(STYLE_NAMES[style])}
            aria-label={t(STYLE_NAMES[style])}
            class="style"
            style:background={fillToCss(look.fill)}
            style:border="{Math.max(1, look.strokeWidth / 2)}px {look.strokeStyle === 'dashed'
              ? 'dashed'
              : 'solid'}
            {look.strokeWidth ? look.stroke : 'transparent'}"
            style:box-shadow={look.shadow ? `0 2px 3px ${look.shadow.color}` : undefined}
            onclick={() => {
              applyStyle(style, slot)
              close()
            }}
          ></button>
        {/each}
      {/each}
    </div>
  {/snippet}
</Popover>

<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn label={t('Border')} data-command="toolbar.shape.Border" active={open}>
      <Icon icon={Brush} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="outline-panel">
      <div class="field">
        <span class="field-label">{t('Color')}</span>
        <ColorPickerPopover
          label="Border color"
          allowGradient
          value={s.strokeGradient ?? s.stroke ?? '#1f232d'}
          onChange={(fill) =>
            editor.updateElements(
              ids,
              (el) => {
                if (el.type !== 'shape') return
                // a gradient line keeps its first stop as the colour
                if (typeof fill === 'string') {
                  el.stroke = fill
                  delete el.strokeGradient
                } else {
                  el.strokeGradient = fill
                  el.stroke = fill.stops[0]?.color ?? el.stroke
                }
              },
              { transient: true },
            )}
        />
      </div>
      <div class="field" data-outline-width>
        <span class="field-label">{t('Width')}</span>
        <NumberField
          value={s.strokeWidth}
          min={0}
          max={60}
          width={40}
          suffix="px"
          onCommit={(v) => set({ strokeWidth: v })}
        />
      </div>
      <!-- the stroke fades out over this share of its length (design-formatting.md, Stroke fade) -->
      <div class="field" data-outline-fade>
        <span class="field-label">{t('Fade at end')}</span>
        <NumberField
          value={Math.round((s.strokeFade ?? 0) * 100)}
          min={0}
          max={100}
          width={40}
          suffix="%"
          ariaLabel={t('Fade at end')}
          command="toolbar.shape.Fade at end"
          onCommit={(v) =>
            editor.updateElements(ids, (el) => {
              if (el.type !== 'shape') return
              if (v > 0) el.strokeFade = v / 100
              else delete el.strokeFade
            })}
        />
      </div>
      <div class="field">
        <span class="field-label">{t('Style')}</span>
        <Segmented
          options={STROKE_STYLES.map((o) => ({ ...o, label: t(o.label) }))}
          value={s.strokeStyle ?? 'solid'}
          onChange={(v) => set({ strokeStyle: v, strokeDash: undefined })}
          disabled={isLayeredKind(s.strokeKind)}
        />
      </div>
      <div class="select-field" data-outline="strokeKind">
        <span class="field-label" id="{uid}-strokeKind">{t('Line kind')}</span>
        <LazySelect
          class="kind-select"
          labelledby="{uid}-strokeKind"
          value={lineKindValue(s)}
          options={LINE_KINDS.map((o) => ({ value: o.value, label: t(o.label) }))}
          onchange={(e) => {
            const value = e.currentTarget.value
            editor.updateElements(ids, (el) => {
              if (el.type === 'shape') setLineKind(el, value)
            })
          }}
        />
      </div>
      {#each OUTLINE as row (row.key)}
        <div class="select-field" data-outline={row.key}>
          <span class="field-label" id="{uid}-{row.key}">{t(row.label)}</span>
          <LazySelect
            class="kind-select"
            labelledby="{uid}-{row.key}"
            disabled={row.key === 'strokeCompound' && isLayeredKind(s.strokeKind)}
            value={(s[row.key] ?? '') as string}
            options={row.options.map((o) => ({ value: o.value as string, label: t(o.label) }))}
            onchange={(e) => setOutline(row.key, e.currentTarget.value)}
          />
        </div>
      {/each}
    </div>
  {/snippet}
</Popover>

<FlipButtons {ids} type="shape" />
<EffectsPopover {els} />

<style>
  .shapes {
    max-height: 20rem;
    overflow-y: auto;
    padding-bottom: 0.75rem;
  }

  .styles {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 0.375rem;
    padding: 0.75rem;
  }

  .style {
    height: 1.75rem;
    border-radius: 0.375rem;
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .style:hover {
      scale: 110% 110%;
    }
  }

  .outline-panel {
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

  .select-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  /* the LazySelect's trigger (a child component's button) */
  .select-field :global(.kind-select) {
    width: 7rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }
</style>
