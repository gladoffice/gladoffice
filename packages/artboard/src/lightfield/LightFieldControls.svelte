<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Orbit } from 'lucide'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import SliderRow from '../components/toolbar/SliderRow.svelte'
  import { GHOST_BTN } from '../components/toolbar/shared'
  import IconBtn from '../components/ui/IconBtn.svelte'
  import Popover from '../components/ui/Popover.svelte'
  import { t } from '../i18n'
  import { editor } from '../store/editorStore.svelte'
  import type { LightFieldElement } from '../types-lightfield'
  import { fillColor } from '../utils/recolor'
  import { applyPreset, colorsOf, FIELD_PRESETS, presetOf, withColors } from './presets'

  let { el }: { el: LightFieldElement } = $props()
  const preset = $derived(presetOf(el.field))
  const colors = $derived(colorsOf(el.field))
  const ground = $derived(
    editor.page.backgroundImage ? undefined : (fillColor(editor.page.background) ?? undefined),
  )
  const speed = $derived(Math.round((el.field.speed ?? 1) * 100))
  const brightness = $derived(Math.round((el.field.exposure ?? 1) * 100))
  const swatches = [
    ['First color', 'lightfield.color.1'],
    ['Second color', 'lightfield.color.2'],
  ] as const

  function edit(change: (element: LightFieldElement) => void, transient = false) {
    editor.updateElements(
      [el.id],
      (element) => {
        if (element.type === 'lightfield') change(element)
      },
      { transient },
    )
  }

  function setColor(index: number, value: string) {
    edit((element) => {
      const pair = colorsOf(element.field)
      pair[index] = value
      element.field = withColors(element.field, pair)
    })
  }

  function setPercent(key: 'speed' | 'exposure', value: number) {
    edit(({ field }) => {
      if (value === 100) delete field[key]
      else field[key] = value / 100
    }, true)
  }
</script>

<Popover width={260}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Light field')}
      active={open}
      data-lightfield-controls
      data-command="lightfield.Light field"
    >
      <Icon icon={Orbit} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="options">
      <div class="presets">
        {#each FIELD_PRESETS as { id, label } (id)}
          <button
            type="button"
            class={GHOST_BTN}
            aria-pressed={preset === id}
            data-lightfield-preset={id}
            data-command="lightfield.preset.{id}"
            onclick={() =>
              edit((element) => {
                element.field = applyPreset(element.field, id, ground)
              })}>{t(label)}</button
          >
        {/each}
      </div>
      <div class="colors">
        {#each swatches as [label, command], i (label)}
          <div class="color">
            {t(label)}
            <ColorDropdown
              label={t(label)}
              value={colors[i] ?? '#000000'}
              live={false}
              data-lightfield-color={String(i + 1)}
              {command}
              onPick={(hex) => {
                if (hex) setColor(i, hex)
              }}
            />
          </div>
        {/each}
      </div>
      <SliderRow
        label={t('Speed')}
        command="lightfield.Speed"
        display="{speed}%"
        value={speed}
        min={25}
        max={400}
        step={5}
        onChange={(value) => setPercent('speed', value)}
      />
      <SliderRow
        label={t('Brightness')}
        command="lightfield.Brightness"
        display="{brightness}%"
        value={brightness}
        min={0}
        max={300}
        step={5}
        onChange={(value) => setPercent('exposure', value)}
      />
    </div>
  {/snippet}
</Popover>

<style>
  .options {
    padding: 0.75rem;
  }
  .presets,
  .colors {
    display: grid;
    gap: 0.3rem;
    margin-bottom: 0.75rem;
  }
  .presets {
    grid-template-columns: repeat(3, 1fr);
  }
  .presets [aria-pressed='true'] {
    background: var(--color-brand-50);
    border-color: var(--accent);
  }
  .colors {
    grid-template-columns: 1fr 1fr;
  }
  .color {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
  }
  .color :global(.color-well) {
    width: 100%;
  }
</style>
