<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  Properties › Rectangle (corner radii) and Properties › Ellipse (radii, arc angles and arc
  type) of the selected rectangles or ellipses (docs/spec/svg-editor.md, Shape handles).
-->
<script lang="ts">
  import { ARC_TYPES, arcFields, isPartialEllipse } from '../../model/arc'
  import { roundedCorners } from '../../model/handled-shape'
  import { isArtboard } from '../../model/artboards'
  import { DEFAULT_FILL } from '../../model/factories'
  import { ARTBOARD_ATTR, type ArcType, type EllipseNode, type RectNode } from '../../model/types'
  import { SetNodePropsCommand, type NodePropsPatches } from '../../store/commands'
  import { getEditor } from '../../store/editor.svelte'
  import { eachNode, sharedValue } from './fields'
  import NumericProperty from './NumericProperty.svelte'
  import '../../i18n/en-late'

  let { nodes }: { nodes: RectNode[] | EllipseNode[] } = $props()

  const editor = getEditor()
  const { t } = editor
  const uid = $props.id()
  const rects = $derived(nodes.filter((node) => node.type === 'rect'))
  const ellipses = $derived(nodes.filter((node) => node.type === 'ellipse'))
  // a whole ellipse reads as 0° to 360°; its arc type does nothing
  const arcs = $derived(ellipses.map((node) => (isPartialEllipse(node) ? node : null)))
  const anyWhole = $derived(arcs.some((arc) => arc === null))
  const arcTypes = $derived(new Set(arcs.map((arc) => arc?.arcType ?? 'slice')))

  const ARC_LABELS = {
    slice: 'props.arcType.slice',
    arc: 'props.arcType.arc',
    chord: 'props.arcType.chord',
  } as const

  function execute(patches: NodePropsPatches, label: string, mergeKey?: string): void {
    const command = SetNodePropsCommand(
      nodes.map((node) => node.id),
      patches,
    )
    command.label = label
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }

  /**
   * The arcs as one typing in an angle field found them: each keystroke is computed from
   * these, so an in-between value (End 3 on the way to 30, equal to Start) that makes the
   * ellipse whole does not lose the other angle and the arc type.
   */
  let angleEdit: { mergeKey: string; arcs: Map<string, EllipseNode | null> } | null = null

  function setAngle(side: 'start' | 'end', value: number, mergeKey: string): void {
    if (angleEdit?.mergeKey !== mergeKey)
      angleEdit = {
        mergeKey,
        arcs: new Map(ellipses.map((node) => [node.id, isPartialEllipse(node) ? node : null])),
      }
    const before = angleEdit.arcs
    execute(
      eachNode(ellipses, (node) => {
        const arc = before.has(node.id)
          ? before.get(node.id)!
          : isPartialEllipse(node)
            ? node
            : null
        const start = side === 'start' ? value : (arc?.startAngle ?? 0)
        const end = side === 'end' ? value : (arc?.endAngle ?? 0)
        return arcFields(start, end, arc?.arcType ?? 'slice')
      }),
      'Set arc',
      mergeKey,
    )
  }

  /**
   * Once a radius is typed: an ry equal to rx is left out, as the file leaves it out. Not per
   * key, or typing 30 over an rx of 1 with ry 3 would drop ry at the 3 and lose it.
   */
  function tidyRadii(mergeKey: string): void {
    execute(
      eachNode(rects, (node) => {
        const tidy = roundedCorners(node.rx, node.ry ?? node.rx)
        return tidy.ry === node.ry ? undefined : tidy
      }),
      'Set corner radius',
      mergeKey,
    )
  }

  /**
   * An artboard has no paint, or it would cover what it exports; an artboard that becomes a
   * plain rectangle again gets the paint of a new one, or it could not be seen.
   */
  function setArtboard(on: boolean): void {
    execute(
      eachNode(rects, (node) => {
        const { [ARTBOARD_ATTR]: _mark, ...attrs } = node.attrs ?? {}
        if (on)
          return { attrs: { ...attrs, [ARTBOARD_ATTR]: '' }, fill: { kind: 'none' }, stroke: null }
        return {
          attrs,
          ...(node.fill.kind === 'none' && !node.stroke ? { fill: DEFAULT_FILL } : {}),
        }
      }),
      'Set artboard',
    )
  }

  function setArcType(type: ArcType): void {
    execute(
      eachNode(ellipses, (node) => (isPartialEllipse(node) ? { arcType: type } : undefined)),
      'Set arc type',
    )
  }
</script>

{#if rects.length > 0}
  <section class="property-section shape-property-section">
    <h2>{t('props.rectangle')}</h2>
    <div class="property-grid property-grid-single transform-rows">
      <NumericProperty
        fieldKey="rect-rx"
        label={t('props.radiusX')}
        value={sharedValue(rects.map((node) => node.rx))}
        min={0}
        onChange={(value, mergeKey) =>
          // an absent ry follows rx, as in SVG; a set one stays while typing
          execute(
            eachNode(rects, () => ({ rx: Math.max(0, value) })),
            'Set corner radius',
            mergeKey,
          )}
        onCommit={tidyRadii}
      />
      <NumericProperty
        fieldKey="rect-ry"
        label={t('props.radiusY')}
        value={sharedValue(rects.map((node) => node.ry ?? node.rx))}
        min={0}
        onChange={(value, mergeKey) =>
          execute(
            eachNode(rects, () => ({ ry: Math.max(0, value) })),
            'Set corner radius',
            mergeKey,
          )}
        onCommit={tidyRadii}
      />
    </div>
    <label class="property-checkbox" title={t('artboards.hint')}>
      <input
        type="checkbox"
        checked={rects.every(isArtboard)}
        onchange={(event) => setArtboard(event.currentTarget.checked)}
      />
      <span>{t('artboards.artboard')}</span>
    </label>
  </section>
{:else}
  <section class="property-section shape-property-section">
    <h2>{t('props.ellipse')}</h2>
    <div class="property-grid property-grid-single transform-rows">
      <NumericProperty
        fieldKey="ellipse-rx"
        label={t('props.radiusX')}
        value={sharedValue(ellipses.map((node) => node.rx))}
        min={0.01}
        onChange={(value, mergeKey) =>
          execute(
            eachNode(ellipses, () => ({ rx: Math.max(0.01, value) })),
            'Set ellipse radius X',
            mergeKey,
          )}
      />
      <NumericProperty
        fieldKey="ellipse-ry"
        label={t('props.radiusY')}
        value={sharedValue(ellipses.map((node) => node.ry))}
        min={0.01}
        onChange={(value, mergeKey) =>
          execute(
            eachNode(ellipses, () => ({ ry: Math.max(0.01, value) })),
            'Set ellipse radius Y',
            mergeKey,
          )}
      />
      <NumericProperty
        fieldKey="ellipse-start"
        label={t('props.arcStart')}
        value={sharedValue(arcs.map((arc) => arc?.startAngle ?? 0))}
        suffix="°"
        onChange={(value, mergeKey) => setAngle('start', value, mergeKey)}
      />
      <NumericProperty
        fieldKey="ellipse-end"
        label={t('props.arcEnd')}
        value={sharedValue(arcs.map((arc) => arc?.endAngle ?? 360))}
        suffix="°"
        onChange={(value, mergeKey) => setAngle('end', value, mergeKey)}
      />
    </div>
    <div class="wide-property-field">
      <span id="{uid}-arc-type">{t('props.arcType')}</span>
      <div class="segmented-control" role="group" aria-labelledby="{uid}-arc-type">
        {#each ARC_TYPES as type (type)}
          {@const active = !anyWhole && arcTypes.size === 1 && arcTypes.has(type)}
          <button
            type="button"
            class={active ? 'is-active' : undefined}
            aria-pressed={active}
            disabled={anyWhole}
            onclick={() => setArcType(type)}>{t(ARC_LABELS[type])}</button
          >
        {/each}
      </div>
    </div>
  </section>
{/if}

<style>
  .property-checkbox {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--control-height);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .property-checkbox input {
    accent-color: var(--svg-accent);
    cursor: inherit;
  }
</style>
