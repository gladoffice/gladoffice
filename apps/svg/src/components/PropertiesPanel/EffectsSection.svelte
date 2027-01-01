<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Blend mode, blur and drop shadow of the selected layers (docs/spec/svg-effects.md). -->
<script lang="ts">
  import {
    BLEND_MODES,
    clampBlur,
    DEFAULT_SHADOW,
    MAX_BLUR,
    normalizeShadow,
  } from '../../model/effects'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import type { BlendMode, DropShadow, SceneNode } from '../../model/types'
  import { forAll, SetNodePropsCommand, type NodePropsPatches } from '../../store/commands'
  import { getEditor } from '../../store/editor.svelte'
  import { MASK_MODES, type MaskMode } from '../../model/clip'
  import { SetMaskModeCommand } from '../../store/clip-actions'
  import { hexColor, parseColor } from '../ColorPicker/color'
  import ColorPicker from '../ColorPicker/ColorPicker.svelte'
  import Icon from '../Icon.svelte'
  import { eachNode } from './fields'
  import NumericProperty from './NumericProperty.svelte'
  import '../../i18n/en-late'

  let { nodes }: { nodes: SceneNode[] } = $props()

  const editor = getEditor()
  const { t } = editor
  const uid = $props.id()
  const first = $derived(nodes[0])
  const shadow = $derived(first?.shadow)
  const blurs = $derived(nodes.map((node) => node.blur ?? 0))
  const blur = $derived(blurs.every((value) => value === blurs[0]) ? (blurs[0] ?? 0) : '')
  // an imported filter the model cannot hold; a blur or shadow replaces it
  const keptFilter = $derived(nodes.some((node) => node.attrs?.filter !== undefined))

  const blendKey = (mode: BlendMode) => `props.blend.${mode}` as const
  // the opacity mask's mode, when every selected layer is a masked group
  const masked = $derived(
    nodes.length > 0 && nodes.every((node) => node.type === 'group' && node.mask !== undefined),
  )
  const maskModes = $derived(
    new Set(nodes.map((node) => (node.type === 'group' ? node.mask : undefined))),
  )

  function execute(patches: NodePropsPatches, label: string, mergeKey?: string) {
    const command = SetNodePropsCommand(
      nodes.map((node) => node.id),
      patches,
    )
    command.label = label
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }

  function changeShadow(fields: Partial<DropShadow>, label: string, mergeKey?: string) {
    // each layer keeps its own other shadow fields
    execute(
      eachNode(nodes, (node) => ({
        shadow: normalizeShadow(fields, node.shadow ?? DEFAULT_SHADOW),
      })),
      label,
      mergeKey,
    )
  }
</script>

<section class="property-section" aria-labelledby="{uid}-effects">
  <h2 id="{uid}-effects">{t('props.effects')}</h2>
  {#if keptFilter}
    <p class="effects-kept">{t('props.keptFilter')}</p>
  {/if}
  <div class="wide-property-field">
    <span id="{uid}-blend">{t('props.blend')}</span>
    <LazySelect
      labelledby="{uid}-blend"
      value={first?.blend ?? 'normal'}
      options={[
        { value: 'normal', label: t('props.blend.normal') },
        ...BLEND_MODES.map((mode) => ({ value: mode, label: t(blendKey(mode)) })),
      ]}
      onchange={(event) => {
        const value = event.currentTarget.value
        execute(
          forAll({ blend: value === 'normal' ? undefined : (value as BlendMode) }),
          'Set blend mode',
        )
      }}
    />
  </div>
  {#if masked}
    <div class="wide-property-field">
      <span id="{uid}-mask-mode">{t('props.maskMode')}</span>
      <LazySelect
        labelledby="{uid}-mask-mode"
        value={maskModes.size === 1 ? [...maskModes][0] : ''}
        options={MASK_MODES.map((mode) => ({ value: mode, label: t(`props.maskMode.${mode}`) }))}
        onchange={(event) =>
          editor.document.execute(
            SetMaskModeCommand(
              nodes.map((node) => node.id),
              event.currentTarget.value as MaskMode,
            ),
          )}
      />
    </div>
  {/if}
  <div class="property-grid property-grid-single transform-rows">
    <NumericProperty
      fieldKey="blur"
      label={t('props.blur')}
      value={blur}
      min={0}
      max={MAX_BLUR}
      step={0.5}
      onChange={(value, mergeKey) =>
        execute(forAll({ blur: clampBlur(value) || undefined }), 'Set blur', mergeKey)}
    />
  </div>
  <div class="property-section-heading">
    <h3 id="{uid}-shadow">{t('props.shadow')}</h3>
    <button
      class={['section-toggle', shadow && 'is-on']}
      type="button"
      data-command="svg.shadow.toggle"
      aria-label={t(shadow ? 'props.removeShadow' : 'props.addShadow')}
      title={t(shadow ? 'props.removeShadow' : 'props.addShadow')}
      onclick={() =>
        execute(
          shadow
            ? forAll({ shadow: undefined })
            : // a layer that has a shadow keeps it
              eachNode(nodes, (node) => (node.shadow ? undefined : { shadow: DEFAULT_SHADOW })),
          shadow ? 'Remove shadow' : 'Add shadow',
        )}><Icon name={shadow ? 'minus' : 'plus'} /></button
    >
  </div>
  {#if shadow}
    <div
      class="property-grid property-grid-single transform-rows"
      role="group"
      aria-labelledby="{uid}-shadow"
    >
      <NumericProperty
        fieldKey="shadow-x"
        label={t('props.shadowX')}
        value={shadow.x}
        onChange={(value, mergeKey) => changeShadow({ x: value }, 'Set shadow X', mergeKey)}
      />
      <NumericProperty
        fieldKey="shadow-y"
        label={t('props.shadowY')}
        value={shadow.y}
        onChange={(value, mergeKey) => changeShadow({ y: value }, 'Set shadow Y', mergeKey)}
      />
      <NumericProperty
        fieldKey="shadow-blur"
        label={t('props.shadowBlur')}
        value={shadow.blur}
        min={0}
        max={MAX_BLUR}
        step={0.5}
        onChange={(value, mergeKey) => changeShadow({ blur: value }, 'Set shadow blur', mergeKey)}
      />
      <NumericProperty
        fieldKey="shadow-opacity"
        label={t('props.shadowOpacity')}
        value={Math.round(shadow.opacity * 100)}
        min={0}
        max={100}
        suffix="%"
        onChange={(value, mergeKey) =>
          changeShadow({ opacity: value / 100 }, 'Set shadow opacity', mergeKey)}
      />
    </div>
    <ColorPicker
      command="svg.paint.shadow"
      label={t('props.shadowColor')}
      kinds={['solid']}
      paint={{ kind: 'solid', color: shadow.color }}
      onChange={(paint, mergeKey) => {
        if (paint.kind === 'solid')
          changeShadow({ color: hexColor(parseColor(paint.color)) }, 'Set shadow color', mergeKey)
      }}
    />
  {/if}
</section>

<style>
  .effects-kept {
    margin: 0;
    color: var(--text-tertiary);
    font-size: var(--text-xs);
  }

  .property-section-heading h3 {
    margin: 0;
    font-size: inherit;
    font-weight: inherit;
  }
</style>
