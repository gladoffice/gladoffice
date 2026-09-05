import { useMemo, useRef, useState } from 'react'
import { nodeWithOverrides } from '../../engine/apply'
import { sampleProject } from '../../engine/sample'
import { msg, t } from '../../i18n'
import { sanitizeMarkup } from '../../io/svg-preserve'
import { alignNodes, distributeNodes } from '../../model/align'
import type { AlignMode, DistributionAxis } from '../../model/align'
import { compensateTransformForAnchor, getNodeWorldBBox } from '../../model/geometry'
import type {
  AnimatableProperty,
  ForeignNode,
  KeyframeValue,
  Paint,
  Project,
  SceneNode,
  Stroke,
} from '../../model/types'
import { SetNodePropsCommand } from '../../store/commands'
import type { Command, NodePropsPatch } from '../../store/commands'
import { useDocumentStore } from '../../store/document'
import { useModeStore } from '../../store/mode'
import { usePlaybackStore } from '../../store/playback'
import { useSelectionStore } from '../../store/selection'
import { useTimelineStore } from '../../store/timeline'
import { SetKeyframeCommand } from '../../store/track-commands'
import { measureMarkupBBox } from '../../utils/svg-measure'
import { ColorPicker } from '../ColorPicker'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'
import { showToast } from '../Toasts'

type FieldName = 'x' | 'y' | 'width' | 'height' | 'rotation' | 'skewX' | 'scaleX' | 'scaleY' | 'opacity'

interface FieldDefinition {
  name: FieldName
  labelKey: string
  step: number
  min?: number
  max?: number
  suffix?: string
  animationProperty?: AnimatableProperty
}

/** Skew stays inside the range where the matrix is still invertible. */
const SKEW_LIMIT = 89

const TRANSFORM_FIELDS: FieldDefinition[] = [
  { name: 'x', labelKey: 'props.x', step: 1, animationProperty: 'x' },
  { name: 'y', labelKey: 'props.y', step: 1, animationProperty: 'y' },
  { name: 'width', labelKey: 'props.widthShort', step: 1, min: 0.01 },
  { name: 'height', labelKey: 'props.heightShort', step: 1, min: 0.01 },
  { name: 'rotation', labelKey: 'props.rotationShort', step: 1, suffix: '°', animationProperty: 'rotation' },
  { name: 'skewX', labelKey: 'props.skewXShort', step: 1, min: -SKEW_LIMIT, max: SKEW_LIMIT, suffix: '°' },
  { name: 'scaleX', labelKey: 'props.scaleXShort', step: 0.01, animationProperty: 'scaleX' },
  { name: 'scaleY', labelKey: 'props.scaleYShort', step: 0.01, animationProperty: 'scaleY' },
]

const OPACITY_FIELD: FieldDefinition = {
  name: 'opacity', labelKey: 'props.opacity', step: 1, min: 0, suffix: '%', animationProperty: 'opacity',
}

const NODE_ICONS: Record<SceneNode['type'], IconName> = {
  group: 'group', rect: 'rect', ellipse: 'ellipse', line: 'line', polygon: 'polygon',
  path: 'path', text: 'text', image: 'image', foreign: 'foreign',
}

const DEFAULT_STROKE: Stroke = {
  paint: { kind: 'solid', color: '#4f8cff' },
  width: 2,
  cap: 'round',
  join: 'round',
  dash: [],
  dashOffset: 0,
}

let propertyEditSequence = 0

function nextMergeKey(field: string): string {
  propertyEditSequence += 1
  return `property-${field}-${propertyEditSequence}`
}

function rounded(value: number): number {
  return Number(value.toFixed(3))
}

function dimension(project: Project, node: SceneNode, axis: 'width' | 'height'): number {
  if (node.type === 'rect' || node.type === 'image') return node[axis]
  if (node.type === 'ellipse') return axis === 'width' ? node.rx * 2 : node.ry * 2
  if (node.type === 'line') return Math.abs(axis === 'width' ? node.x2 : node.y2)
  return getNodeWorldBBox(project, node.id)[axis]
}

function fieldValue(project: Project, node: SceneNode, field: FieldName): number {
  if (field === 'width' || field === 'height') return dimension(project, node, field)
  if (field === 'opacity') return node.opacity * 100
  if (field === 'skewX') return node.transform.skewX ?? 0
  return node.transform[field]
}

function dimensionPatch(project: Project, node: SceneNode, axis: 'width' | 'height', value: number): NodePropsPatch {
  const safeValue = Math.max(0.01, value)
  if (node.type === 'rect' || node.type === 'image') return { [axis]: safeValue }
  if (node.type === 'ellipse') return axis === 'width' ? { rx: safeValue / 2 } : { ry: safeValue / 2 }
  if (node.type === 'line') {
    if (axis === 'width') return { x2: (node.x2 < 0 ? -1 : 1) * safeValue }
    return { y2: (node.y2 < 0 ? -1 : 1) * safeValue }
  }

  const current = dimension(project, node, axis)
  if (current === 0) return {}
  return {
    transform: axis === 'width'
      ? { scaleX: node.transform.scaleX * (safeValue / current) }
      : { scaleY: node.transform.scaleY * (safeValue / current) },
  }
}

function patchForField(project: Project, node: SceneNode, field: FieldName, value: number): NodePropsPatch {
  if (field === 'width' || field === 'height') return dimensionPatch(project, node, field, value)
  if (field === 'opacity') return { opacity: Math.min(1, Math.max(0, value / 100)) }
  if (field === 'skewX') return { transform: { skewX: Math.min(SKEW_LIMIT, Math.max(-SKEW_LIMIT, value)) } }
  return { transform: { [field]: value } }
}

function sharedValue(values: number[]): number | '' {
  if (values.length === 0) return ''
  return values.every((value) => Math.abs(value - values[0]) < 0.0001) ? rounded(values[0]) : ''
}

function sharedString(values: string[]): string {
  if (values.length === 0) return ''
  return values.every((value) => value === values[0]) ? values[0] : ''
}

interface KeyframeControl {
  active: boolean
  animated: boolean
  disabled?: boolean
  property: AnimatableProperty
  onSet(): void
}

function KeyframeButton({ active, animated, disabled, property, onSet }: KeyframeControl) {
  // Design mode keeps the animated tint on the field but drops the diamonds.
  const designMode = useModeStore((state) => state.mode === 'design')
  if (designMode) return null
  const stateClass = active ? ' is-on' : animated ? ' is-animated' : ' is-off'
  const propertyLabel = t(`timeline.property.${property}`)
  return (
    <button
      className={`keyframe-toggle${stateClass}`}
      type="button"
      disabled={disabled}
      aria-label={t('props.setKeyframe', { property: propertyLabel })}
      aria-pressed={active}
      title={disabled ? t('props.solidPaintRequired') : t('props.setKeyframeAtTime', { property: propertyLabel })}
      onClick={onSet}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        <polygon points="5,.5 9.5,5 5,9.5 .5,5" />
      </svg>
    </button>
  )
}

function NumericProperty({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  suffix,
  fieldKey,
  keyframe,
}: {
  label: string
  value: number | ''
  onChange(value: number, mergeKey: string): void
  step?: number
  min?: number
  max?: number
  suffix?: string
  fieldKey: string
  keyframe?: KeyframeControl
}) {
  const mergeKey = useRef('')
  return (
    <div className={`property-field${keyframe ? ' is-animatable' : ''}${keyframe?.animated ? ' is-animated' : ''}`}>
      <span>{label}</span>
      <span className="property-input-wrap">
        <input
          aria-label={label}
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          placeholder={value === '' ? t('props.mixed') : undefined}
          onFocus={() => { mergeKey.current = nextMergeKey(fieldKey) }}
          onChange={(event) => {
            if (event.target.value === '') return
            const nextValue = Number(event.target.value)
            if (!Number.isFinite(nextValue)) return
            if (!mergeKey.current) mergeKey.current = nextMergeKey(fieldKey)
            onChange(nextValue, mergeKey.current)
          }}
        />
        {suffix && <span className="property-suffix">{suffix}</span>}
      </span>
      {keyframe && <KeyframeButton {...keyframe} />}
    </div>
  )
}

function AnchorProperty({
  x,
  y,
  onChange,
}: {
  x: number | ''
  y: number | ''
  onChange(axis: 'x' | 'y', value: number, mergeKey: string): void
}) {
  const mergeKeys = useRef({ x: '', y: '' })
  const input = (axis: 'x' | 'y', value: number | '') => (
    <input
      aria-label={t('props.anchorAxis', { axis: axis.toUpperCase() })}
      type="number"
      inputMode="decimal"
      value={value}
      step={1}
      placeholder={value === '' ? t('props.mixed') : undefined}
      onFocus={() => { mergeKeys.current[axis] = nextMergeKey(`anchor-${axis}`) }}
      onChange={(event) => {
        if (event.target.value === '') return
        const nextValue = Number(event.target.value)
        if (!Number.isFinite(nextValue)) return
        if (!mergeKeys.current[axis]) mergeKeys.current[axis] = nextMergeKey(`anchor-${axis}`)
        onChange(axis, nextValue, mergeKeys.current[axis])
      }}
    />
  )

  return (
    <div className="property-field anchor-property-field">
      <span>{t('props.anchor')}</span>
      <span className="anchor-input-pair">
        {input('x', x)}
        <span aria-hidden="true">×</span>
        {input('y', y)}
      </span>
    </div>
  )
}

/** Markup editor for a preserved element; parse errors never reach the document. */
function ForeignSection({ node }: { node: ForeignNode }) {
  const [markup, setMarkup] = useState(node.markup)
  const [invalid, setInvalid] = useState(false)

  const apply = () => {
    const parsed = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
      'image/svg+xml',
    )
    if (parsed.querySelector('parsererror')) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    // The markup goes straight onto the canvas, so it is sanitised like an import.
    const safe = sanitizeMarkup(markup)
    if (safe.stripped) {
      setMarkup(safe.markup)
      showToast(msg('io.svg.scriptStripped'), 'warning')
    }
    const command = SetNodePropsCommand([node.id], {
      markup: safe.markup,
      bbox: measureMarkupBBox(safe.markup),
    })
    command.label = 'Edit markup'
    useDocumentStore.getState().execute(command)
  }

  return (
    <section className="property-section shape-property-section foreign-properties" aria-labelledby="foreign-properties-heading">
      <h2 id="foreign-properties-heading">{t('props.foreign')}</h2>
      <div className="foreign-tag-row">
        <span>{t('props.foreign.tag')}</span>
        <output className="foreign-tag">{node.tag}</output>
      </div>
      <label className="wide-property-field is-stacked foreign-markup-field">
        <span>{t('props.foreign.markup')}</span>
        <textarea
          rows={8}
          spellCheck={false}
          value={markup}
          onChange={(event) => setMarkup(event.target.value)}
        />
      </label>
      {invalid && <p className="foreign-markup-error" role="alert">{t('props.foreign.invalidMarkup')}</p>}
      <button className="foreign-apply" type="button" onClick={apply}>{t('props.foreign.apply')}</button>
    </section>
  )
}

function resultCommand(label: string, transform: (project: Project) => Project): Command {
  return {
    label,
    apply: transform,
    invert(preApplyProject) { return preApplyProject },
  }
}

function sameType<T extends SceneNode['type']>(nodes: SceneNode[], type: T): nodes is Array<Extract<SceneNode, { type: T }>> {
  return nodes.length > 0 && nodes.every((node) => node.type === type)
}

export function PropertiesPanel() {
  const project = useDocumentStore((state) => state.project)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const sampledProject = useMemo(() => {
    const overrides = sampleProject(project, currentTime)
    return {
      ...project,
      nodes: Object.fromEntries(Object.entries(project.nodes).map(([id, node]) => (
        [id, nodeWithOverrides(node, overrides.get(id))]
      ))),
    }
  }, [currentTime, project])
  const nodes = selectedIds.flatMap((id) => sampledProject.nodes[id] ? [sampledProject.nodes[id]] : [])

  if (nodes.length === 0) {
    return (
      <div className="empty-panel">
        <p>{t('props.noSelection')}</p>
        <span>{t('props.noSelectionHint')}</span>
      </div>
    )
  }

  const executePatches = (patches: NodePropsPatch | Record<string, NodePropsPatch>, label: string, mergeKey?: string) => {
    const command = SetNodePropsCommand(selectedIds, patches)
    command.label = label
    command.mergeKey = mergeKey
    useDocumentStore.getState().execute(command)
  }
  const changeField = (field: FieldName, value: number, mergeKey: string) => {
    executePatches(
      Object.fromEntries(nodes.map((node) => [node.id, patchForField(sampledProject, node, field, value)])),
      `Set ${field}`,
      mergeKey,
    )
  }
  const changeAnchor = (axis: 'x' | 'y', value: number, mergeKey: string) => {
    executePatches(
      Object.fromEntries(nodes.map((node) => {
        const compensated = compensateTransformForAnchor(
          node.transform,
          axis === 'x' ? value : node.transform.anchorX,
          axis === 'y' ? value : node.transform.anchorY,
        )
        return [node.id, {
          transform: {
            x: compensated.x,
            y: compensated.y,
            anchorX: compensated.anchorX,
            anchorY: compensated.anchorY,
          },
        }]
      })),
      `Set anchor ${axis.toUpperCase()}`,
      mergeKey,
    )
  }
  const changeStroke = (update: (stroke: Stroke) => Stroke, label: string, mergeKey?: string) => {
    executePatches(
      Object.fromEntries(nodes.map((node) => [node.id, { stroke: update(node.stroke ?? DEFAULT_STROKE) }])),
      label,
      mergeKey,
    )
  }
  const animationValue = (node: SceneNode, property: AnimatableProperty): KeyframeValue | undefined => {
    switch (property) {
      case 'x':
      case 'y':
      case 'rotation':
      case 'scaleX':
      case 'scaleY':
        return node.transform[property]
      case 'opacity':
        return node.opacity
      case 'fillColor':
        return node.fill.kind === 'solid' ? node.fill.color : undefined
      case 'strokeColor':
        return node.stroke?.paint.kind === 'solid' ? node.stroke.paint.color : undefined
      case 'strokeWidth':
        return node.stroke?.width
      case 'dashOffset':
        return node.stroke?.dashOffset
      case 'pathD':
        return node.type === 'path' ? node.d : undefined
    }
  }
  const hasKeyframe = (property: AnimatableProperty) => nodes.some((node) => (
    project.tracks.some((track) => (
      track.nodeId === node.id
      && track.property === property
      && track.keyframes.some((keyframe) => Math.abs(keyframe.time - currentTime) < 1e-6)
    ))
  ))
  const hasAnimatedTrack = (property: AnimatableProperty) => nodes.some((node) => (
    project.tracks.some((track) => (
      track.nodeId === node.id && track.property === property && track.keyframes.length > 0
    ))
  ))
  const setKeyframes = (property: AnimatableProperty) => {
    for (const node of nodes) {
      const value = animationValue(node, property)
      if (value === undefined) continue
      useDocumentStore.getState().execute(SetKeyframeCommand(node.id, property, currentTime, value))
      useTimelineStore.getState().revealNode(node.id)
    }
  }
  const keyframeControl = (property: AnimatableProperty, disabled = false): KeyframeControl => ({
    active: hasKeyframe(property),
    animated: hasAnimatedTrack(property),
    disabled,
    property,
    onSet: () => setKeyframes(property),
  })
  const align = (mode: AlignMode) => {
    useDocumentStore.getState().execute(resultCommand(`Align ${mode}`, (current) => alignNodes(current, selectedIds, mode)))
  }
  const distribute = (axis: DistributionAxis) => {
    useDocumentStore.getState().execute(resultCommand(`Distribute ${axis}`, (current) => distributeNodes(current, selectedIds, axis)))
  }

  const first = nodes[0]
  const stroke = first.stroke
  // Foreign nodes paint themselves through their own markup.
  const paintable = nodes.some((node) => node.type !== 'foreign')

  return (
    <div className="properties-panel">
      <div className="selection-summary">
        <span className="selection-type-icon"><Icon name={nodes.length === 1 ? NODE_ICONS[first.type] : 'group'} /></span>
        <strong>{nodes.length === 1 ? first.name : t('props.objects', { count: nodes.length })}</strong>
        <span>{nodes.length === 1 ? t(`props.type.${first.type}`) : t('props.multipleSelection')}</span>
      </div>

      {nodes.length >= 2 && (
        <section className="property-section" aria-labelledby="arrange-properties-heading">
          <h2 id="arrange-properties-heading">{t('props.alignDistribute')}</h2>
          <div className="arrange-buttons">
            <button type="button" title={t('props.alignLeft')} aria-label={t('props.alignLeft')} onClick={() => align('left')}><Icon name="alignLeft" /></button>
            <button type="button" title={t('props.alignHorizontalCenters')} aria-label={t('props.alignHorizontalCenters')} onClick={() => align('centerX')}><Icon name="alignCenterX" /></button>
            <button type="button" title={t('props.alignRight')} aria-label={t('props.alignRight')} onClick={() => align('right')}><Icon name="alignRight" /></button>
            <button type="button" title={t('props.alignTop')} aria-label={t('props.alignTop')} onClick={() => align('top')}><Icon name="alignTop" /></button>
            <button type="button" title={t('props.alignVerticalCenters')} aria-label={t('props.alignVerticalCenters')} onClick={() => align('centerY')}><Icon name="alignCenterY" /></button>
            <button type="button" title={t('props.alignBottom')} aria-label={t('props.alignBottom')} onClick={() => align('bottom')}><Icon name="alignBottom" /></button>
            {nodes.length >= 3 && (
              <>
                <button type="button" title={t('props.distributeHorizontally')} aria-label={t('props.distributeHorizontally')} onClick={() => distribute('horizontal')}><Icon name="distributeHorizontal" /></button>
                <button type="button" title={t('props.distributeVertically')} aria-label={t('props.distributeVertically')} onClick={() => distribute('vertical')}><Icon name="distributeVertical" /></button>
              </>
            )}
          </div>
        </section>
      )}

      <section className="property-section" aria-labelledby="transform-properties-heading">
        <h2 id="transform-properties-heading">{t('props.transform')}</h2>
        <div className="property-grid">
          {TRANSFORM_FIELDS.slice(0, 6).map((definition) => (
            <NumericProperty
              key={definition.name}
              fieldKey={definition.name}
              label={t(definition.labelKey)}
              value={sharedValue(nodes.map((node) => fieldValue(sampledProject, node, definition.name)))}
              min={definition.min}
              max={definition.max}
              step={definition.step}
              suffix={definition.suffix}
              keyframe={definition.animationProperty
                ? keyframeControl(definition.animationProperty)
                : undefined}
              onChange={(value, mergeKey) => changeField(definition.name, value, mergeKey)}
            />
          ))}
          <AnchorProperty
            x={sharedValue(nodes.map((node) => node.transform.anchorX))}
            y={sharedValue(nodes.map((node) => node.transform.anchorY))}
            onChange={changeAnchor}
          />
          {TRANSFORM_FIELDS.slice(6).map((definition) => (
            <NumericProperty
              key={definition.name}
              fieldKey={definition.name}
              label={t(definition.labelKey)}
              value={sharedValue(nodes.map((node) => fieldValue(sampledProject, node, definition.name)))}
              min={definition.min}
              max={definition.max}
              step={definition.step}
              suffix={definition.suffix}
              keyframe={definition.animationProperty
                ? keyframeControl(definition.animationProperty)
                : undefined}
              onChange={(value, mergeKey) => changeField(definition.name, value, mergeKey)}
            />
          ))}
        </div>
      </section>

      <section className="property-section" aria-labelledby="appearance-properties-heading">
        <h2 id="appearance-properties-heading">{t('props.appearance')}</h2>
        <div className="property-grid property-grid-single">
          <NumericProperty
            fieldKey={OPACITY_FIELD.name}
            label={t(OPACITY_FIELD.labelKey)}
            value={sharedValue(nodes.map((node) => fieldValue(sampledProject, node, OPACITY_FIELD.name)))}
            min={OPACITY_FIELD.min}
            max={100}
            step={OPACITY_FIELD.step}
            suffix={OPACITY_FIELD.suffix}
            keyframe={keyframeControl('opacity')}
            onChange={(value, mergeKey) => changeField('opacity', value, mergeKey)}
          />
        </div>
      </section>

      {paintable && (
        <section className="property-section paint-section" aria-labelledby="fill-properties-heading">
          <h2 id="fill-properties-heading">{t('props.fill')}</h2>
          <div className="animatable-property-row">
            <ColorPicker
              label={t('props.fill')}
              paint={first.fill}
              animated={hasAnimatedTrack('fillColor')}
              onChange={(paint: Paint, mergeKey) => executePatches({ fill: paint }, 'Change fill', mergeKey)}
            />
            <KeyframeButton {...keyframeControl('fillColor', nodes.some((node) => node.fill.kind !== 'solid'))} />
          </div>
        </section>
      )}

      {paintable && (
        <section className="property-section paint-section" aria-labelledby="stroke-properties-heading">
          <div className="property-section-heading">
            <h2 id="stroke-properties-heading">{t('props.stroke')}</h2>
            <button
              className={`section-toggle${stroke ? ' is-on' : ''}`}
              type="button"
              aria-label={t(stroke ? 'props.removeStroke' : 'props.addStroke')}
              title={t(stroke ? 'props.removeStroke' : 'props.addStroke')}
              onClick={() => executePatches({ stroke: stroke ? null : DEFAULT_STROKE }, stroke ? 'Remove stroke' : 'Add stroke')}
            >
              <Icon name={stroke ? 'minus' : 'plus'} />
            </button>
          </div>
          {stroke && (
            <>
              <div className="animatable-property-row">
                <ColorPicker
                  label={t('props.stroke')}
                  paint={stroke.paint}
                  animated={hasAnimatedTrack('strokeColor')}
                  onChange={(paint, mergeKey) => changeStroke((current) => ({ ...current, paint }), 'Change stroke paint', mergeKey)}
                />
                <KeyframeButton {...keyframeControl('strokeColor', nodes.some((node) => node.stroke?.paint.kind !== 'solid'))} />
              </div>
              <div className="property-grid property-grid-wide-labels stroke-grid">
                <NumericProperty
                  fieldKey="stroke-width"
                  label={t('props.strokeWidth')}
                  value={stroke.width}
                  min={0}
                  step={0.5}
                  keyframe={keyframeControl('strokeWidth', nodes.some((node) => !node.stroke))}
                  onChange={(value, mergeKey) => changeStroke((current) => ({ ...current, width: Math.max(0, value) }), 'Set stroke width', mergeKey)}
                />
                <NumericProperty
                  fieldKey="dash-offset"
                  label={t('props.dashOffset')}
                  value={stroke.dashOffset}
                  keyframe={keyframeControl('dashOffset', nodes.some((node) => !node.stroke))}
                  onChange={(value, mergeKey) => changeStroke((current) => ({ ...current, dashOffset: value }), 'Set dash offset', mergeKey)}
                />
              </div>
              <label className="wide-property-field">
                <span>{t('props.cap')}</span>
                <select value={stroke.cap} onChange={(event) => changeStroke((current) => ({ ...current, cap: event.target.value as Stroke['cap'] }), 'Set stroke cap')}>
                  <option value="butt">{t('props.cap.butt')}</option><option value="round">{t('props.cap.round')}</option><option value="square">{t('props.cap.square')}</option>
                </select>
              </label>
              <label className="wide-property-field">
                <span>{t('props.join')}</span>
                <select value={stroke.join} onChange={(event) => changeStroke((current) => ({ ...current, join: event.target.value as Stroke['join'] }), 'Set stroke join')}>
                  <option value="miter">{t('props.join.miter')}</option><option value="round">{t('props.join.round')}</option><option value="bevel">{t('props.join.bevel')}</option>
                </select>
              </label>
              <label className="wide-property-field">
                <span>{t('props.dash')}</span>
                <input
                  key={stroke.dash.join(' ')}
                  defaultValue={stroke.dash.join(' ')}
                  placeholder={t('props.dashExample')}
                  onBlur={(event) => {
                    const dash = event.target.value.split(/[ ,]+/).filter(Boolean).map(Number).filter((value) => Number.isFinite(value) && value >= 0)
                    changeStroke((current) => ({ ...current, dash }), 'Set stroke dash')
                  }}
                  onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                />
              </label>
            </>
          )}
        </section>
      )}

      {nodes.length === 1 && first.type === 'foreign' && (
        <ForeignSection key={`${first.id}:${first.markup}`} node={first} />
      )}

      {sameType(nodes, 'rect') && (
        <section className="property-section shape-property-section">
          <h2>{t('props.rectangle')}</h2>
          <div className="property-grid property-grid-wide-labels">
            <NumericProperty
              fieldKey="rect-rx" label={t('props.radius')} value={sharedValue(nodes.map((node) => node.rx))} min={0}
              onChange={(value, mergeKey) => executePatches({ rx: Math.max(0, value) }, 'Set corner radius', mergeKey)}
            />
          </div>
        </section>
      )}

      {sameType(nodes, 'ellipse') && (
        <section className="property-section shape-property-section">
          <h2>{t('props.ellipse')}</h2>
          <div className="property-grid property-grid-wide-labels">
            <NumericProperty
              fieldKey="ellipse-rx" label={t('props.radiusX')} value={sharedValue(nodes.map((node) => node.rx))} min={0.01}
              onChange={(value, mergeKey) => executePatches({ rx: Math.max(0.01, value) }, 'Set ellipse radius X', mergeKey)}
            />
            <NumericProperty
              fieldKey="ellipse-ry" label={t('props.radiusY')} value={sharedValue(nodes.map((node) => node.ry))} min={0.01}
              onChange={(value, mergeKey) => executePatches({ ry: Math.max(0.01, value) }, 'Set ellipse radius Y', mergeKey)}
            />
          </div>
        </section>
      )}

      {sameType(nodes, 'polygon') && (
        <section className="property-section shape-property-section shape-readout">
          <h2>{t('props.polygon')}</h2>
          <span>{t('props.pointCount')}</span><output>{nodes.length === 1 ? nodes[0].points.length : t('props.mixed')}</output>
        </section>
      )}

      {sameType(nodes, 'path') && (
        <section className="property-section shape-property-section path-properties">
          <h2>{t('props.path')}</h2>
          <div className="animatable-property-row">
            <label className="wide-property-field is-stacked path-data-field">
              <span>{t('props.pathData')}</span>
              <textarea
                value={sharedString(nodes.map((node) => node.d))}
                placeholder={nodes.length > 1 ? t('props.mixed') : undefined}
                spellCheck={false}
                onChange={(event) => executePatches({ d: event.target.value }, 'Set path data', 'property-path-data')}
              />
            </label>
            <KeyframeButton {...keyframeControl('pathD')} />
          </div>
        </section>
      )}

      {sameType(nodes, 'text') && (
        <section className="property-section shape-property-section text-properties">
          <h2>{t('props.text')}</h2>
          <label className="wide-property-field is-stacked">
            <span>{t('props.content')}</span>
            <textarea
              value={nodes.length === 1 ? nodes[0].text : ''}
              placeholder={nodes.length > 1 ? t('props.mixed') : undefined}
              onChange={(event) => executePatches({ text: event.target.value }, 'Edit text', 'property-text-content')}
            />
          </label>
          <label className="wide-property-field">
            <span>{t('props.font')}</span>
            <input value={nodes[0].fontFamily} onChange={(event) => executePatches({ fontFamily: event.target.value }, 'Set font family', 'property-font-family')} />
          </label>
          <div className="property-grid property-grid-wide-labels">
            <NumericProperty
              fieldKey="font-size" label={t('props.size')} value={sharedValue(nodes.map((node) => node.fontSize))} min={1}
              onChange={(value, mergeKey) => executePatches({ fontSize: Math.max(1, value) }, 'Set font size', mergeKey)}
            />
            <NumericProperty
              fieldKey="font-weight" label={t('props.weight')} value={sharedValue(nodes.map((node) => node.fontWeight))} min={1} max={1000}
              onChange={(value, mergeKey) => executePatches({ fontWeight: Math.round(value) }, 'Set font weight', mergeKey)}
            />
          </div>
          <label className="wide-property-field">
            <span>{t('props.anchor')}</span>
            <select value={nodes[0].textAnchor} onChange={(event) => executePatches({ textAnchor: event.target.value as 'start' | 'middle' | 'end' }, 'Set text anchor')}>
              <option value="start">{t('props.textAnchor.start')}</option><option value="middle">{t('props.textAnchor.middle')}</option><option value="end">{t('props.textAnchor.end')}</option>
            </select>
          </label>
        </section>
      )}
    </div>
  )
}
