<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { alignNodes, distributeNodes } from '../../model/align'
  import type { AlignMode, DistributionAxis } from '../../model/align'
  import { DEFAULT_STROKE } from '../../model/factories'
  import type { Unit } from '@gladoffice/ui/units'
  import {
    compensateTransformForAnchor,
    getNodeLocalBBox,
    getNodeWorldBBox,
  } from '../../model/geometry'
  import type { AnimatableProperty, Paint, Project, SceneNode, Stroke } from '../../model/types'
  import { hasBackground, NEW_BACKGROUND, NO_BACKGROUND } from '../../model/background'
  import { keepsPreservedPaint, withoutKeptStroke } from '../../io/svg-serialization'
  import { shapeSizePatch } from '../../hooks/shape-tool'
  import { valueOnNode } from '../../store/animation-interceptor'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { SetArtboardCommand } from '../../store/project-commands'
  import type { Command, NodePropsPatch, NodePropsPatches } from '../../store/commands'
  import { SetKeyframeCommand } from '../../store/track-commands'
  import { BOOLEAN_MODES, booleanSelection, booleanShapeIds } from '../../store/boolean-actions'
  import { boneEntries, indentedName } from '../BonesPanel/tree'
  import ColorPicker from '../ColorPicker/ColorPicker.svelte'
  import Icon, { NODE_ICONS } from '../Icon.svelte'
  import { eachNode, sharedValue } from './fields'
  import type { KeyframeControl } from './fields'
  import { takesMarkers } from '../../model/markers'
  import KeyframeButton from './KeyframeButton.svelte'
  import NumberInput from '../NumberInput.svelte'
  import NumericProperty from './NumericProperty.svelte'
  import { boneSection, handleKit, withHandles } from '../../lazy-parts'
  import { familyValue, loadTextFonts, textFaces } from '../../utils/text-fonts'

  const TEXT_ALIGNMENTS = [
    { anchor: 'start', labelKey: 'props.alignText.left' },
    { anchor: 'middle', labelKey: 'props.alignText.center' },
    { anchor: 'end', labelKey: 'props.alignText.right' },
  ] as const

  type FieldName =
    'x' | 'y' | 'width' | 'height' | 'rotation' | 'skewX' | 'scaleX' | 'scaleY' | 'opacity'

  interface FieldDefinition {
    name: FieldName
    labelKey: string
    step: number
    min?: number
    max?: number
    /** none for X, Y, W and H, px not written: the canvas is px only (docs/spec/shell.md,
     *  Units inside number fields) */
    suffix?: Unit
    animationProperty?: AnimatableProperty
  }

  /** Skew stays inside the range where the matrix is still invertible. */
  const SKEW_LIMIT = 89

  const TRANSFORM_FIELDS: FieldDefinition[] = [
    { name: 'x', labelKey: 'props.x', step: 1, animationProperty: 'x' },
    { name: 'y', labelKey: 'props.y', step: 1, animationProperty: 'y' },
    { name: 'width', labelKey: 'props.widthShort', step: 1, min: 0.01 },
    { name: 'height', labelKey: 'props.heightShort', step: 1, min: 0.01 },
    {
      name: 'rotation',
      labelKey: 'props.rotation',
      step: 1,
      suffix: '°',
      animationProperty: 'rotation',
    },
    {
      name: 'skewX',
      labelKey: 'props.skew',
      step: 1,
      min: -SKEW_LIMIT,
      max: SKEW_LIMIT,
      suffix: '°',
    },
    {
      name: 'scaleX',
      labelKey: 'props.scaleX',
      step: 0.01,
      suffix: '×',
      animationProperty: 'scaleX',
    },
    {
      name: 'scaleY',
      labelKey: 'props.scaleY',
      step: 0.01,
      suffix: '×',
      animationProperty: 'scaleY',
    },
  ]

  const OPACITY_FIELD: FieldDefinition = {
    name: 'opacity',
    labelKey: 'props.opacity',
    step: 1,
    min: 0,
    suffix: '%',
    animationProperty: 'opacity',
  }

  function dimension(project: Project, node: SceneNode, axis: 'width' | 'height'): number {
    if (node.type === 'rect' || node.type === 'image') return node[axis]
    if (node.type === 'ellipse') return axis === 'width' ? node.rx * 2 : node.ry * 2
    if (node.type === 'line') return Math.abs(axis === 'width' ? node.x2 : node.y2)
    if (node.type === 'shape')
      return node[axis] * Math.abs(axis === 'width' ? node.transform.scaleX : node.transform.scaleY)
    return getNodeWorldBBox(project, node.id)[axis]
  }

  function fieldValue(project: Project, node: SceneNode, field: FieldName): number {
    if (field === 'width' || field === 'height') return dimension(project, node, field)
    if (field === 'opacity') return node.opacity * 100
    if (field === 'skewX') return node.transform.skewX ?? 0
    return node.transform[field]
  }

  function dimensionPatch(
    project: Project,
    node: SceneNode,
    axis: 'width' | 'height',
    value: number,
    design: boolean,
  ): NodePropsPatch {
    const safeValue = Math.max(0.01, value)
    // a gallery shape draws its outline again; in Animate mode its scale is keyed instead
    const redrawn = node.type === 'shape' && design ? shapeSizePatch(node, axis, safeValue) : null
    if (redrawn) return redrawn
    if (node.type === 'rect' || node.type === 'image') return { [axis]: safeValue }
    if (node.type === 'ellipse')
      return axis === 'width' ? { rx: safeValue / 2 } : { ry: safeValue / 2 }
    if (node.type === 'line') {
      if (axis === 'width') return { x2: (node.x2 < 0 ? -1 : 1) * safeValue }
      return { y2: (node.y2 < 0 ? -1 : 1) * safeValue }
    }

    const current = dimension(project, node, axis)
    if (current === 0) return {}
    return {
      transform:
        axis === 'width'
          ? { scaleX: node.transform.scaleX * (safeValue / current) }
          : { scaleY: node.transform.scaleY * (safeValue / current) },
    }
  }

  function patchForField(
    project: Project,
    node: SceneNode,
    field: FieldName,
    value: number,
    design: boolean,
  ): NodePropsPatch {
    if (field === 'width' || field === 'height')
      return dimensionPatch(project, node, field, value, design)
    if (field === 'opacity') return { opacity: Math.min(1, Math.max(0, value / 100)) }
    if (field === 'skewX')
      return { transform: { skewX: Math.min(SKEW_LIMIT, Math.max(-SKEW_LIMIT, value)) } }
    return { transform: { [field]: value } }
  }

  function sharedString(values: string[]): string {
    if (values.length === 0) return ''
    return values.every((value) => value === values[0]) ? values[0] : ''
  }

  function resultCommand(label: string, transform: (project: Project) => Project): Command {
    return {
      label,
      apply: transform,
      invert(preApplyProject) {
        return preApplyProject
      },
    }
  }

  function sameType<T extends SceneNode['type']>(
    nodes: SceneNode[],
    type: T,
  ): nodes is Array<Extract<SceneNode, { type: T }>> {
    return nodes.length > 0 && nodes.every((node) => node.type === type)
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  const editor = getEditor()
  const { t } = editor
  // several tabs share one page: the headings' ids are this tab's own
  const uid = $props.id()
  const project = $derived(editor.document.project)
  const currentTime = $derived(editor.playback.currentTime)
  const selectedIds = $derived(editor.selection.selectedIds)
  // The Node tool edits anchors, so the Path section takes the geometry slot.
  const nodeTool = $derived(editor.tool.active === 'node')
  const sampledProject = $derived(editor.displayProject)
  const nodes = $derived(
    selectedIds.flatMap((id) => (sampledProject.nodes[id] ? [sampledProject.nodes[id]] : [])),
  )
  const first = $derived(nodes[0])
  const stroke = $derived(first?.stroke)
  // a kept stroke paint (url(), context-stroke) is read-only: None or Solid replaces it
  const strokeKept = $derived(nodes.some(keptStrokePaint))
  const stroked = $derived(Boolean(stroke) || (first ? keptStrokePaint(first) : false))
  // a gradient angle spans the shape's own box (docs/spec/svg-editor.md, Gradient direction)
  // only for a gradient shared by every selected layer (fillMixed, strokeMixed)
  const paintBox = $derived(first ? (getNodeLocalBBox(first) ?? undefined) : undefined)
  const fillMixed = $derived(new Set(nodes.map((node) => paintKey(node, 'fill'))).size > 1)
  const strokeMixed = $derived(new Set(nodes.map((node) => paintKey(node, 'stroke'))).size > 1)
  // Foreign nodes paint themselves through their own markup.
  const paintable = $derived(nodes.some((node) => node.type !== 'foreign'))
  /** The Bone dropdown's value when the selected parts are on different bones. */
  const MIXED_BONE = 'mixed:'
  const bones = $derived(boneEntries(project))
  // Union, Subtract, Intersect, Exclude need two shapes (docs/spec/svg-editor.md, Editing)
  const canCombine = $derived(booleanShapeIds(project, selectedIds).length >= 2)
  const BOOLEAN_KEYS = {
    union: 'Union',
    subtract: 'Subtract',
    intersect: 'Intersect',
    exclude: 'Exclude',
  } as const
  // the Bone dropdown reads the document, where `boneId` lives
  const attachedBone = $derived.by(() => {
    const ids = selectedIds.map((id) => project.nodes[id]?.boneId ?? '')
    return ids.every((id) => id === ids[0]) ? (ids[0] ?? '') : null
  })
  // the further bones the one selected path bends over; null: it cannot bend
  const bendWith = $derived.by(() => {
    const node = selectedIds.length === 1 ? project.nodes[selectedIds[0]!] : undefined
    return node?.type === 'path' && node.boneId && bones.length > 1
      ? (node.bendBoneIds ?? [])
      : null
  })
  const BEND_BONES = 'bend:'

  function executePatches(patches: NodePropsPatches, label: string, mergeKey?: string) {
    const command = SetNodePropsCommand(selectedIds, patches)
    command.label = label
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }

  /** The same patch for every selected layer. */
  function executePatch(patch: NodePropsPatch, label: string, mergeKey?: string) {
    executePatches(forAll(patch), label, mergeKey)
  }

  function changeField(field: FieldName, value: number, mergeKey: string) {
    executePatches(
      eachNode(nodes, (node) =>
        patchForField(sampledProject, node, field, value, editor.mode.mode === 'design'),
      ),
      `Set ${field}`,
      mergeKey,
    )
  }

  function changeAnchor(axis: 'x' | 'y', value: number, mergeKey: string) {
    executePatches(
      eachNode(nodes, (node) => {
        const compensated = compensateTransformForAnchor(
          node.transform,
          axis === 'x' ? value : node.transform.anchorX,
          axis === 'y' ? value : node.transform.anchorY,
        )
        return {
          transform: {
            x: compensated.x,
            y: compensated.y,
            anchorX: compensated.anchorX,
            anchorY: compensated.anchorY,
          },
        }
      }),
      `Set anchor ${axis.toUpperCase()}`,
      mergeKey,
    )
  }

  /**
   * A stroke edit changes the layers that have a stroke (a kept `url()` paint is one, its
   * width, cap and join modelled): a paint edit replaces only the paint.
   */
  let dashTyped = false

  function changeStroke(update: (stroke: Stroke) => Stroke, label: string, mergeKey?: string) {
    executePatches(
      eachNode(nodes, (node) =>
        // a kept paint's stroke is a modelled stroke with paint none: the edit keeps the paint
        node.stroke ? { stroke: update(node.stroke) } : undefined,
      ),
      label,
      mergeKey,
    )
  }

  /**
   * A stroke paint the importer kept as written (a `url()` pattern, `context-stroke`): the
   * paint stays in `attrs` (the model's stroke, if any, has paint none and holds the width,
   * cap, join and dash), so the panel only replaces the paint.
   */
  function keptStrokePaint(node: SceneNode): boolean {
    return keepsPreservedPaint(node, 'stroke')
  }

  /** A kept stroke paint replaced: the paint and every `stroke-*` attribute kept with it go. */
  function replaceKeptStroke(node: SceneNode, stroke: Stroke | null): NodePropsPatch {
    return { stroke, attrs: withoutKeptStroke(node.attrs ?? {}) }
  }

  /** A new stroke paint: a stroke keeps its width, cap, join and dash; a kept paint goes. */
  function changeStrokePaint(paint: Paint, mergeKey: string) {
    executePatches(
      eachNode(nodes, (node) =>
        keptStrokePaint(node)
          ? replaceKeptStroke(
              node,
              paint.kind === 'none' ? null : { ...(node.stroke ?? DEFAULT_STROKE), paint },
            )
          : node.stroke
            ? { stroke: { ...node.stroke, paint } }
            : undefined,
      ),
      'Change stroke paint',
      mergeKey,
    )
  }

  /**
   * A layer's fill or stroke paint as a comparable key, a kept `url(…)` paint included:
   * the picker edits a gradient only when every selected layer has the same paint.
   */
  function paintKey(node: SceneNode, which: 'fill' | 'stroke'): string {
    const paint = which === 'fill' ? node.fill : (node.stroke?.paint ?? null)
    return JSON.stringify([paint, node.attrs?.[which] ?? null])
  }

  function hasKeyframe(property: AnimatableProperty): boolean {
    return nodes.some((node) =>
      project.tracks.some(
        (track) =>
          track.nodeId === node.id &&
          track.property === property &&
          track.keyframes.some((keyframe) => Math.abs(keyframe.time - currentTime) < 1e-6),
      ),
    )
  }

  function hasAnimatedTrack(property: AnimatableProperty): boolean {
    return nodes.some((node) =>
      project.tracks.some(
        (track) =>
          track.nodeId === node.id && track.property === property && track.keyframes.length > 0,
      ),
    )
  }

  function setKeyframes(property: AnimatableProperty) {
    for (const node of nodes) {
      const value = valueOnNode(node, property)
      if (value === undefined) continue
      editor.document.execute(SetKeyframeCommand(node.id, property, currentTime, value))
      editor.timeline.revealNode(node.id)
    }
  }

  function keyframeControl(property: AnimatableProperty, disabled = false): KeyframeControl {
    return {
      active: hasKeyframe(property),
      animated: hasAnimatedTrack(property),
      disabled,
      property,
      onSet: () => setKeyframes(property),
    }
  }

  function align(mode: AlignMode) {
    editor.document.execute(
      resultCommand(`Align ${mode}`, (current) => alignNodes(current, selectedIds, mode)),
    )
  }

  function distribute(axis: DistributionAxis) {
    editor.document.execute(
      resultCommand(`Distribute ${axis}`, (current) => distributeNodes(current, selectedIds, axis)),
    )
  }

  function sharedField(field: FieldName): number | '' {
    return sharedValue(nodes.map((node) => fieldValue(sampledProject, node, field)))
  }
</script>

{#snippet transformField(definition: FieldDefinition)}
  <NumericProperty
    fieldKey={definition.name}
    label={t(definition.labelKey)}
    value={sharedField(definition.name)}
    min={definition.min}
    max={definition.max}
    step={definition.step}
    suffix={definition.suffix ?? 'px'}
    showUnit={!!definition.suffix}
    keyframe={definition.animationProperty
      ? keyframeControl(definition.animationProperty)
      : undefined}
    onChange={(value, mergeKey) => changeField(definition.name, value, mergeKey)}
  />
{/snippet}

{#snippet anchorInput(axis: 'x' | 'y', value: number | '')}
  <NumberInput
    aria-label={t('props.anchorAxis', { axis: axis.toUpperCase() })}
    fieldKey={`anchor-${axis}`}
    unit="px"
    showUnit={false}
    {value}
    step={1}
    placeholder={value === '' ? t('props.mixed') : undefined}
    onChange={(nextValue, mergeKey) => changeAnchor(axis, nextValue, mergeKey)}
  />
{/snippet}

<!-- a bone's section loads with the first selected bone (lazy-parts.ts) -->
{#if nodes.length === 0 && editor.selectedBone}
  {@const BoneSection = boneSection.need()}
  {#if BoneSection}<BoneSection bone={editor.selectedBone} />{/if}
{:else if nodes.length === 0}
  <!-- Nothing selected: the artboard (docs/spec/svg-editor.md, Artboard settings). -->
  <div class="properties-panel">
    <section class="property-section" aria-labelledby="{uid}-artboard">
      <h2 id="{uid}-artboard">{t('props.artboard')}</h2>
      <div class="property-grid property-grid-single transform-rows">
        <NumericProperty
          fieldKey="artboard-width"
          label={t('props.width')}
          value={project.width}
          min={1}
          onChange={(value, mergeKey) =>
            editor.document.execute(SetArtboardCommand({ width: value }, mergeKey))}
        />
        <NumericProperty
          fieldKey="artboard-height"
          label={t('props.height')}
          value={project.height}
          min={1}
          onChange={(value, mergeKey) =>
            editor.document.execute(SetArtboardCommand({ height: value }, mergeKey))}
        />
      </div>
    </section>
    <section class="property-section paint-section" aria-labelledby="{uid}-background">
      <h2 id="{uid}-background">{t('props.background')}</h2>
      <ColorPicker
        command="svg.paint.background"
        label={t('props.background')}
        kinds={['none', 'solid']}
        paint={hasBackground(project.background)
          ? { kind: 'solid', color: project.background }
          : { kind: 'none' }}
        onChange={(paint, mergeKey) =>
          editor.document.execute(
            SetArtboardCommand(
              {
                background:
                  paint.kind === 'solid'
                    ? paint.color
                    : paint.kind === 'none'
                      ? NO_BACKGROUND
                      : NEW_BACKGROUND,
              },
              mergeKey,
            ),
          )}
      />
    </section>
  </div>
{:else}
  <!-- Effects, the font field and the dropdowns load with the layer-kind parts (lazy-parts.ts,
       handleKit): out of the first open (quality.md, Budgets) -->
  {@const kit = handleKit.need(() => {})}
  {@const EffectsSection = kit?.EffectsSection}
  {@const FontField = kit?.FontField}
  {@const LazySelect = kit?.LazySelect}
  <div class="properties-panel">
    <div class="selection-summary">
      <span class="selection-type-icon"
        ><Icon name={nodes.length === 1 ? NODE_ICONS[first.type] : 'group'} /></span
      >
      <strong
        >{nodes.length === 1 ? first.name : t('props.objects', { count: nodes.length })}</strong
      >
      <span
        >{nodes.length === 1 ? t(`props.type.${first.type}`) : t('props.multipleSelection')}</span
      >
    </div>

    <!-- One layer aligns to the artboard, two or more to each other. -->
    <section class="property-section" aria-labelledby="arrange-properties-heading">
      <h2 id="arrange-properties-heading">{t('props.alignDistribute')}</h2>
      <div class="arrange-buttons">
        <button
          type="button"
          title={t('props.alignLeft')}
          aria-label={t('props.alignLeft')}
          data-command="svg.align.left"
          onclick={() => align('left')}><Icon name="alignLeft" /></button
        >
        <button
          type="button"
          title={t('props.alignHorizontalCenters')}
          aria-label={t('props.alignHorizontalCenters')}
          data-command="svg.align.centerX"
          onclick={() => align('centerX')}><Icon name="alignCenterX" /></button
        >
        <button
          type="button"
          title={t('props.alignRight')}
          aria-label={t('props.alignRight')}
          data-command="svg.align.right"
          onclick={() => align('right')}><Icon name="alignRight" /></button
        >
        <button
          type="button"
          title={t('props.alignTop')}
          aria-label={t('props.alignTop')}
          data-command="svg.align.top"
          onclick={() => align('top')}><Icon name="alignTop" /></button
        >
        <button
          type="button"
          title={t('props.alignVerticalCenters')}
          aria-label={t('props.alignVerticalCenters')}
          data-command="svg.align.centerY"
          onclick={() => align('centerY')}><Icon name="alignCenterY" /></button
        >
        <button
          type="button"
          title={t('props.alignBottom')}
          aria-label={t('props.alignBottom')}
          data-command="svg.align.bottom"
          onclick={() => align('bottom')}><Icon name="alignBottom" /></button
        >
        <!-- shown from two layers, so it is found; it acts from three -->
        {#if nodes.length >= 2}
          <button
            type="button"
            disabled={nodes.length < 3}
            title={t('props.distributeHorizontally')}
            aria-label={t('props.distributeHorizontally')}
            data-command="svg.distribute.horizontal"
            onclick={() => distribute('horizontal')}><Icon name="distributeHorizontal" /></button
          >
          <button
            type="button"
            disabled={nodes.length < 3}
            title={t('props.distributeVertically')}
            aria-label={t('props.distributeVertically')}
            data-command="svg.distribute.vertical"
            onclick={() => distribute('vertical')}><Icon name="distributeVertical" /></button
          >
          {#each BOOLEAN_MODES as mode (mode)}
            <button
              type="button"
              disabled={!canCombine}
              title={canCombine
                ? t(`props.boolean${BOOLEAN_KEYS[mode]}`)
                : t('props.booleanDisabled')}
              aria-label={t(`menu.edit.${mode}`)}
              data-command={`svg.edit.${mode}`}
              onclick={() => void booleanSelection(editor, mode)}
              ><Icon name={`boolean${BOOLEAN_KEYS[mode]}`} /></button
            >
          {/each}
        {/if}
      </div>
    </section>

    <!-- the layer-kind parts load on first use (lazy-parts.ts, handleKit) -->
    {#if nodeTool}
      {@const PathSection = handleKit.need(() => {})?.PathSection}
      {#if PathSection}<PathSection project={sampledProject} {nodes} />{/if}
    {:else}
      <section class="property-section" aria-labelledby="transform-properties-heading">
        <h2 id="transform-properties-heading">{t('props.transform')}</h2>
        <!-- X Y, W H in two equal columns, Rotation on its own row; the rarely used
             fields wait under More (docs/spec/svg-editor.md, Properties layout). -->
        <div class="property-grid transform-grid">
          {#each TRANSFORM_FIELDS.slice(0, 4) as definition (definition.name)}
            {@render transformField(definition)}
          {/each}
        </div>
        <div class="property-grid property-grid-single transform-rows">
          {@render transformField(TRANSFORM_FIELDS[4])}
        </div>
        <details class="transform-more">
          <summary>{t('props.more')}</summary>
          <div class="property-grid property-grid-single transform-rows">
            {#each TRANSFORM_FIELDS.slice(5) as definition (definition.name)}
              {@render transformField(definition)}
            {/each}
            <div class="property-field anchor-property-field gladoffice-form">
              <span>{t('props.anchor')}</span>
              <span class="anchor-input-pair">
                {@render anchorInput('x', sharedValue(nodes.map((node) => node.transform.anchorX)))}
                <span aria-hidden="true">×</span>
                {@render anchorInput('y', sharedValue(nodes.map((node) => node.transform.anchorY)))}
              </span>
            </div>
          </div>
        </details>
      </section>
    {/if}

    <section class="property-section" aria-labelledby="appearance-properties-heading">
      <h2 id="appearance-properties-heading">{t('props.appearance')}</h2>
      <div class="property-grid property-grid-single transform-rows">
        <NumericProperty
          fieldKey={OPACITY_FIELD.name}
          label={t(OPACITY_FIELD.labelKey)}
          value={sharedField('opacity')}
          min={OPACITY_FIELD.min}
          max={100}
          step={OPACITY_FIELD.step}
          suffix={OPACITY_FIELD.suffix}
          keyframe={keyframeControl('opacity')}
          onChange={(value, mergeKey) => changeField('opacity', value, mergeKey)}
        />
      </div>
    </section>

    <EffectsSection {nodes} />

    {#if paintable}
      <section class="property-section paint-section" aria-labelledby="fill-properties-heading">
        <h2 id="fill-properties-heading">{t('props.fill')}</h2>
        <div class="animatable-property-row">
          <ColorPicker
            command="svg.paint.fill"
            label={t('props.fill')}
            paint={first.fill}
            box={paintBox}
            animated={hasAnimatedTrack('fillColor')}
            several={nodes.length > 1}
            mixed={fillMixed}
            onOpen={(open) => (editor.view.fillPickerOpen = open)}
            onChange={(paint: Paint, mergeKey) =>
              executePatch({ fill: paint }, 'Change fill', mergeKey)}
          />
          <KeyframeButton
            {...keyframeControl(
              'fillColor',
              nodes.some((node) => node.fill.kind !== 'solid'),
            )}
          />
        </div>
      </section>

      <section class="property-section paint-section" aria-labelledby="stroke-properties-heading">
        <div class="property-section-heading">
          <h2 id="stroke-properties-heading">{t('props.stroke')}</h2>
          <button
            class={['section-toggle', stroked && 'is-on']}
            type="button"
            data-command="svg.stroke.toggle"
            aria-label={t(stroked ? 'props.removeStroke' : 'props.addStroke')}
            title={t(stroked ? 'props.removeStroke' : 'props.addStroke')}
            onclick={() =>
              executePatches(
                stroked
                  ? eachNode(nodes, (node) =>
                      keptStrokePaint(node) ? replaceKeptStroke(node, null) : { stroke: null },
                    )
                  : // a layer that has a stroke, kept ones too, keeps it
                    eachNode(nodes, (node) =>
                      node.stroke || keptStrokePaint(node) ? undefined : { stroke: DEFAULT_STROKE },
                    ),
                stroked ? 'Remove stroke' : 'Add stroke',
              )}><Icon name={stroked ? 'minus' : 'plus'} /></button
          >
        </div>
        {#if stroked}
          <div class="animatable-property-row">
            <ColorPicker
              command="svg.paint.stroke"
              label={t('props.stroke')}
              paint={stroke?.paint ?? { kind: 'none' }}
              box={paintBox}
              animated={hasAnimatedTrack('strokeColor')}
              several={nodes.length > 1}
              mixed={strokeMixed || strokeKept}
              onChange={changeStrokePaint}
            />
            <KeyframeButton
              {...keyframeControl(
                'strokeColor',
                nodes.some((node) => node.stroke?.paint.kind !== 'solid'),
              )}
            />
          </div>
        {/if}
        <!-- a kept stroke paint's width, cap, join and dash are the model's (Kept paints) -->
        {#if stroke}
          <div class="property-grid property-grid-single transform-rows stroke-grid">
            <NumericProperty
              fieldKey="stroke-width"
              label={t('props.strokeWidth')}
              value={stroke.width}
              min={0}
              step={0.5}
              keyframe={keyframeControl(
                'strokeWidth',
                nodes.some((node) => !node.stroke),
              )}
              onChange={(value, mergeKey) =>
                changeStroke(
                  (current) => ({ ...current, width: Math.max(0, value) }),
                  'Set stroke width',
                  mergeKey,
                )}
            />
            <NumericProperty
              fieldKey="dash-offset"
              label={t('props.dashOffset')}
              value={stroke.dashOffset}
              keyframe={keyframeControl(
                'dashOffset',
                nodes.some((node) => !node.stroke),
              )}
              onChange={(value, mergeKey) =>
                changeStroke(
                  (current) => ({ ...current, dashOffset: value }),
                  'Set dash offset',
                  mergeKey,
                )}
            />
          </div>
          <div class="wide-property-field">
            <span id="{uid}-cap">{t('props.cap')}</span>
            <LazySelect
              labelledby="{uid}-cap"
              value={stroke.cap}
              options={[
                { value: 'butt', label: t('props.cap.butt') },
                { value: 'round', label: t('props.cap.round') },
                { value: 'square', label: t('props.cap.square') },
              ]}
              onchange={(event) =>
                changeStroke(
                  (current) => ({ ...current, cap: event.currentTarget.value as Stroke['cap'] }),
                  'Set stroke cap',
                )}
            />
          </div>
          <div class="wide-property-field">
            <span id="{uid}-join">{t('props.join')}</span>
            <LazySelect
              labelledby="{uid}-join"
              value={stroke.join}
              options={[
                { value: 'miter', label: t('props.join.miter') },
                { value: 'round', label: t('props.join.round') },
                { value: 'bevel', label: t('props.join.bevel') },
              ]}
              onchange={(event) =>
                changeStroke(
                  (current) => ({ ...current, join: event.currentTarget.value as Stroke['join'] }),
                  'Set stroke join',
                )}
            />
          </div>
          <label class="wide-property-field">
            <span>{t('props.dash')}</span>
            <input
              value={stroke.dash.join(' ')}
              placeholder={t('props.dashExample')}
              oninput={() => (dashTyped = true)}
              onfocus={() => (dashTyped = false)}
              onblur={(event) => {
                // the field shows the first layer's dash: leaving it untyped must not copy it
                if (!dashTyped) return
                dashTyped = false
                const dash = event.currentTarget.value
                  .split(/[ ,]+/)
                  .filter(Boolean)
                  .map(Number)
                  .filter((value) => Number.isFinite(value) && value >= 0)
                changeStroke((current) => ({ ...current, dash }), 'Set stroke dash')
              }}
              onkeydown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </label>
          {#if nodes.every(takesMarkers)}
            {@const MarkerFields = handleKit.need(() => {})?.MarkerFields}
            {#if MarkerFields}<MarkerFields {nodes} />{/if}
          {/if}
        {/if}
      </section>
    {/if}

    {#if bones.length > 0}
      <section class="property-section">
        <div class="wide-property-field">
          <span aria-hidden="true">{t('bones.attachField')}</span>
          <LazySelect
            aria-label={t('bones.attachField')}
            value={attachedBone ?? MIXED_BONE}
            options={[
              ...(attachedBone === null
                ? [{ value: MIXED_BONE, label: t('props.mixed'), disabled: true }]
                : []),
              { value: '', label: t('bones.none') },
              ...bones.map((entry) => ({ value: entry.bone.id, label: indentedName(entry) })),
            ]}
            onchange={(event) => {
              const value = event.currentTarget.value
              const ids = selectedIds
              if (value !== MIXED_BONE)
                withHandles((kit) => kit.setNodesBone(editor, ids, value || null))
            }}
          />
        </div>
        {#if bendWith}
          <div class="wide-property-field" title={t('bones.bendWithHint')}>
            <span aria-hidden="true">{t('bones.bendWith')}</span>
            <LazySelect
              aria-label={t('bones.bendWith')}
              disabled={editor.mode.mode !== 'design'}
              action
              value={BEND_BONES}
              options={[
                {
                  value: BEND_BONES,
                  label:
                    bendWith.map((id) => project.bones?.[id]?.name).join(', ') || t('bones.none'),
                  disabled: true,
                },
                ...bones
                  .filter(({ bone }) => bone.id !== attachedBone)
                  .map((entry) => ({
                    value: entry.bone.id,
                    label: `${bendWith.includes(entry.bone.id) ? '✓ ' : ''}${indentedName(entry)}`,
                  })),
              ]}
              onchange={(event) => {
                const { value } = event.currentTarget
                const id = selectedIds[0]!
                withHandles((kit) => kit.toggleBendBone(editor, id, value))
              }}
            />
          </div>
        {/if}
      </section>
    {/if}

    {#if nodes.length === 1 && first.type === 'foreign'}
      {@const ForeignSection = handleKit.need(() => {})?.ForeignSection}
      {#key first.id}
        {#if ForeignSection}<ForeignSection node={first} />{/if}
      {/key}
    {/if}

    <!-- loaded with the rectangle's and the ellipse's handles (lazy-parts.ts, handleKit) -->
    {#if sameType(nodes, 'rect') || sameType(nodes, 'ellipse')}
      {@const ShapeSection = handleKit.need(() => {})?.ShapeSection}
      {#if ShapeSection}<ShapeSection {nodes} />{/if}
    {/if}

    {#if sameType(nodes, 'polygon')}
      <section class="property-section shape-property-section shape-readout">
        <h2>{t('props.polygon')}</h2>
        <span>{t('props.pointCount')}</span><output
          >{nodes.length === 1 ? nodes[0].points.length : t('props.mixed')}</output
        >
      </section>
    {/if}

    {#if !nodeTool && sameType(nodes, 'path')}
      <section class="property-section shape-property-section path-properties">
        <h2>{t('props.path')}</h2>
        <div class="animatable-property-row">
          <label class="wide-property-field is-stacked path-data-field">
            <span>{t('props.pathData')}</span>
            <textarea
              value={sharedString(nodes.map((node) => node.d))}
              placeholder={nodes.length > 1 ? t('props.mixed') : undefined}
              spellcheck={false}
              oninput={(event) =>
                executePatch(
                  { d: event.currentTarget.value },
                  'Set path data',
                  'property-path-data',
                )}></textarea>
          </label>
          <KeyframeButton {...keyframeControl('pathD')} />
        </div>
      </section>
    {/if}

    {#if sameType(nodes, 'text')}
      {@const fontWeight = sharedValue(nodes.map((node) => node.fontWeight))}
      <section class="property-section shape-property-section text-properties">
        <h2>{t('props.text')}</h2>
        <label class="wide-property-field is-stacked">
          <span>{t('props.content')}</span>
          <textarea
            value={nodes.length === 1 ? nodes[0].text : ''}
            placeholder={nodes.length > 1 ? t('props.mixed') : undefined}
            oninput={(event) =>
              executePatch(
                { text: event.currentTarget.value },
                'Edit text',
                'property-text-content',
              )}></textarea>
        </label>
        <div class="wide-property-field">
          <span>{t('props.font')}</span>
          <FontField
            value={nodes[0].fontFamily}
            documentFamilies={textFaces(project).map((face) => face.family)}
            onPick={(family) => {
              executePatch({ fontFamily: familyValue(family) }, 'Set font family')
              void loadTextFonts(editor.document.project)
            }}
          />
        </div>
        <div class="property-grid property-grid-single transform-rows">
          <NumericProperty
            fieldKey="font-size"
            label={t('props.size')}
            value={sharedValue(nodes.map((node) => node.fontSize))}
            min={1}
            onChange={(value, mergeKey) =>
              executePatch({ fontSize: Math.max(1, value) }, 'Set font size', mergeKey)}
          />
        </div>
        <div class="wide-property-field">
          <span id="{uid}-weight">{t('props.weight')}</span>
          <LazySelect
            labelledby="{uid}-weight"
            value={String(fontWeight)}
            options={[
              ...(fontWeight === ''
                ? [{ value: '', label: t('props.mixed'), disabled: true }]
                : []),
              { value: '400', label: t('props.weight.regular') },
              { value: '700', label: t('props.weight.bold') },
              ...(fontWeight !== '' && fontWeight !== 400 && fontWeight !== 700
                ? [{ value: String(fontWeight), label: String(fontWeight) }]
                : []),
            ]}
            onchange={(event) =>
              executePatch({ fontWeight: Number(event.currentTarget.value) }, 'Set font weight')}
          />
        </div>
        <div class="wide-property-field">
          <span id="{uid}-alignment">{t('props.alignment')}</span>
          <div class="segmented-control" role="group" aria-labelledby="{uid}-alignment">
            {#each TEXT_ALIGNMENTS as { anchor, labelKey } (anchor)}
              {@const active = nodes.every((node) => node.textAnchor === anchor)}
              <button
                type="button"
                class={active ? 'is-active' : undefined}
                aria-pressed={active}
                onclick={() => executePatch({ textAnchor: anchor }, 'Set text alignment')}
                >{t(labelKey)}</button
              >
            {/each}
          </div>
        </div>
      </section>
    {/if}
  </div>
{/if}
