<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Brush, Shapes } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, ShapeElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import FlipButtons from './FlipButtons.svelte'
  import ShapeGrid from '../pickers/ShapeGrid.svelte'
  import { STROKE_STYLES } from './shared'

  let { els, ids }: { els: ShapeElement[]; ids: string[] } = $props()

  const s = $derived(els[0])
  const set = (patch: Partial<ShapeElement>, transient = false) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>, { transient })
</script>

<Popover width={240}>
  {#snippet trigger(open)}
    <span class="contents" data-toolbar-change-shape>
      <IconBtn label={t('Change shape')} active={open}>
        <Icon icon={Shapes} size={15} />
      </IconBtn>
    </span>
  {/snippet}
  {#snippet children(close)}
    <div class="max-h-80 overflow-y-auto pb-3" data-change-shape>
      <ShapeGrid
        current={s.shapeId}
        onPick={(shapeId) => {
          editor.updateElements(ids, (el) => {
            if (el.type !== 'shape') return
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
  onChange={(fill) => set({ fill }, true)}
/>

<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn label={t('Border')} active={open}>
      <Icon icon={Brush} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col gap-2.5 p-3">
      <div class="flex items-center justify-between">
        <span class="text-xs font-medium text-ink-500">{t('Color')}</span>
        <ColorPickerPopover
          label="Border color"
          value={s.stroke ?? '#1f232d'}
          onChange={(fill) => {
            if (typeof fill === 'string') set({ stroke: fill }, true)
          }}
        />
      </div>
      <div class="flex items-center justify-between">
        <span class="text-xs font-medium text-ink-500">{t('Width')}</span>
        <NumberField
          value={s.strokeWidth}
          min={0}
          max={60}
          width={40}
          suffix="px"
          onCommit={(v) => set({ strokeWidth: v })}
        />
      </div>
      <div class="flex items-center justify-between">
        <span class="text-xs font-medium text-ink-500">{t('Style')}</span>
        <Segmented
          options={STROKE_STYLES.map((o) => ({ ...o, label: t(o.label) }))}
          value={s.strokeStyle ?? 'solid'}
          onChange={(v) => set({ strokeStyle: v })}
        />
      </div>
    </div>
  {/snippet}
</Popover>

<FlipButtons {ids} type="shape" />
<EffectsPopover {els} />
