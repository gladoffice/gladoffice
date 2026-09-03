import { useRef } from 'react'
import { alignNodes, distributeNodes } from '../../model/align'
import type { AlignMode, DistributionAxis } from '../../model/align'
import { getNodeWorldBBox } from '../../model/geometry'
import type { Paint, Project, SceneNode, Stroke } from '../../model/types'
import { SetNodePropsCommand } from '../../store/commands'
import type { Command, NodePropsPatch } from '../../store/commands'
import { useDocumentStore } from '../../store/document'
import { useSelectionStore } from '../../store/selection'
import { ColorPicker } from '../ColorPicker'

type FieldName = 'x' | 'y' | 'width' | 'height' | 'rotation' | 'scaleX' | 'scaleY' | 'opacity'

interface FieldDefinition {
  name: FieldName
  label: string
  step: number
  min?: number
  suffix?: string
}

const FIELDS: FieldDefinition[] = [
  { name: 'x', label: 'X', step: 1 },
  { name: 'y', label: 'Y', step: 1 },
  { name: 'width', label: 'W', step: 1, min: 0.01 },
  { name: 'height', label: 'H', step: 1, min: 0.01 },
  { name: 'rotation', label: 'Rotation', step: 1, suffix: '°' },
  { name: 'scaleX', label: 'Scale X', step: 0.01 },
  { name: 'scaleY', label: 'Scale Y', step: 0.01 },
  { name: 'opacity', label: 'Opacity', step: 1, min: 0, suffix: '%' },
]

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
  return { transform: { [field]: value } }
}

function sharedValue(values: number[]): number | '' {
  if (values.length === 0) return ''
  return values.every((value) => Math.abs(value - values[0]) < 0.0001) ? rounded(values[0]) : ''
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
}: {
  label: string
  value: number | ''
  onChange(value: number, mergeKey: string): void
  step?: number
  min?: number
  max?: number
  suffix?: string
  fieldKey: string
}) {
  const mergeKey = useRef('')
  return (
    <label className="property-field">
      <span>{label}</span>
      <span className="property-input-wrap">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          placeholder={value === '' ? 'Mixed' : undefined}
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
    </label>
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
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const nodes = selectedIds.flatMap((id) => project.nodes[id] ? [project.nodes[id]] : [])

  if (nodes.length === 0) {
    return (
      <div className="empty-panel">
        <p>No selection</p>
        <span>Select an object to inspect its properties.</span>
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
      Object.fromEntries(nodes.map((node) => [node.id, patchForField(project, node, field, value)])),
      `Set ${field}`,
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
  const align = (mode: AlignMode) => {
    useDocumentStore.getState().execute(resultCommand(`Align ${mode}`, (current) => alignNodes(current, selectedIds, mode)))
  }
  const distribute = (axis: DistributionAxis) => {
    useDocumentStore.getState().execute(resultCommand(`Distribute ${axis}`, (current) => distributeNodes(current, selectedIds, axis)))
  }

  const first = nodes[0]
  const stroke = first.stroke

  return (
    <div className="properties-panel">
      <div className="selection-summary">
        <strong>{nodes.length === 1 ? first.name : `${nodes.length} objects`}</strong>
        <span>{nodes.length === 1 ? first.type : 'Multiple selection'}</span>
      </div>

      {nodes.length >= 2 && (
        <section className="property-section" aria-labelledby="arrange-properties-heading">
          <h2 id="arrange-properties-heading">Align & distribute</h2>
          <div className="arrange-buttons">
            <button type="button" title="Align left" onClick={() => align('left')}>┃←</button>
            <button type="button" title="Align horizontal centers" onClick={() => align('centerX')}>┋</button>
            <button type="button" title="Align right" onClick={() => align('right')}>→┃</button>
            <button type="button" title="Align top" onClick={() => align('top')}>━↑</button>
            <button type="button" title="Align vertical centers" onClick={() => align('centerY')}>┄</button>
            <button type="button" title="Align bottom" onClick={() => align('bottom')}>↓━</button>
            {nodes.length >= 3 && (
              <>
                <button type="button" title="Distribute horizontally" onClick={() => distribute('horizontal')}>↔</button>
                <button type="button" title="Distribute vertically" onClick={() => distribute('vertical')}>↕</button>
              </>
            )}
          </div>
        </section>
      )}

      <section className="property-section" aria-labelledby="transform-properties-heading">
        <h2 id="transform-properties-heading">Transform</h2>
        <div className="property-grid">
          {FIELDS.map((definition) => (
            <NumericProperty
              key={definition.name}
              fieldKey={definition.name}
              label={definition.label}
              value={sharedValue(nodes.map((node) => fieldValue(project, node, definition.name)))}
              min={definition.min}
              max={definition.name === 'opacity' ? 100 : undefined}
              step={definition.step}
              suffix={definition.suffix}
              onChange={(value, mergeKey) => changeField(definition.name, value, mergeKey)}
            />
          ))}
        </div>
      </section>

      <section className="property-section paint-section" aria-labelledby="fill-properties-heading">
        <h2 id="fill-properties-heading">Fill</h2>
        <ColorPicker
          label="fill"
          paint={first.fill}
          onChange={(paint: Paint, mergeKey) => executePatches({ fill: paint }, 'Change fill', mergeKey)}
        />
      </section>

      <section className="property-section paint-section" aria-labelledby="stroke-properties-heading">
        <div className="property-section-heading">
          <h2 id="stroke-properties-heading">Stroke</h2>
          <button
            className={`section-toggle${stroke ? ' is-on' : ''}`}
            type="button"
            aria-label={stroke ? 'Remove stroke' : 'Add stroke'}
            onClick={() => executePatches({ stroke: stroke ? null : DEFAULT_STROKE }, stroke ? 'Remove stroke' : 'Add stroke')}
          >
            {stroke ? 'On' : 'Off'}
          </button>
        </div>
        {stroke && (
          <>
            <ColorPicker
              label="stroke"
              paint={stroke.paint}
              onChange={(paint, mergeKey) => changeStroke((current) => ({ ...current, paint }), 'Change stroke paint', mergeKey)}
            />
            <div className="property-grid stroke-grid">
              <NumericProperty
                fieldKey="stroke-width"
                label="Width"
                value={stroke.width}
                min={0}
                step={0.5}
                onChange={(value, mergeKey) => changeStroke((current) => ({ ...current, width: Math.max(0, value) }), 'Set stroke width', mergeKey)}
              />
              <NumericProperty
                fieldKey="dash-offset"
                label="Offset"
                value={stroke.dashOffset}
                onChange={(value, mergeKey) => changeStroke((current) => ({ ...current, dashOffset: value }), 'Set dash offset', mergeKey)}
              />
            </div>
            <label className="wide-property-field">
              <span>Cap</span>
              <select value={stroke.cap} onChange={(event) => changeStroke((current) => ({ ...current, cap: event.target.value as Stroke['cap'] }), 'Set stroke cap')}>
                <option value="butt">Butt</option><option value="round">Round</option><option value="square">Square</option>
              </select>
            </label>
            <label className="wide-property-field">
              <span>Join</span>
              <select value={stroke.join} onChange={(event) => changeStroke((current) => ({ ...current, join: event.target.value as Stroke['join'] }), 'Set stroke join')}>
                <option value="miter">Miter</option><option value="round">Round</option><option value="bevel">Bevel</option>
              </select>
            </label>
            <label className="wide-property-field">
              <span>Dash</span>
              <input
                key={stroke.dash.join(' ')}
                defaultValue={stroke.dash.join(' ')}
                placeholder="e.g. 8 4"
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

      {sameType(nodes, 'rect') && (
        <section className="property-section">
          <h2>Rectangle</h2>
          <div className="property-grid">
            <NumericProperty
              fieldKey="rect-rx" label="Radius" value={sharedValue(nodes.map((node) => node.rx))} min={0}
              onChange={(value, mergeKey) => executePatches({ rx: Math.max(0, value) }, 'Set corner radius', mergeKey)}
            />
          </div>
        </section>
      )}

      {sameType(nodes, 'ellipse') && (
        <section className="property-section">
          <h2>Ellipse</h2>
          <div className="property-grid">
            <NumericProperty
              fieldKey="ellipse-rx" label="Radius X" value={sharedValue(nodes.map((node) => node.rx))} min={0.01}
              onChange={(value, mergeKey) => executePatches({ rx: Math.max(0.01, value) }, 'Set ellipse radius X', mergeKey)}
            />
            <NumericProperty
              fieldKey="ellipse-ry" label="Radius Y" value={sharedValue(nodes.map((node) => node.ry))} min={0.01}
              onChange={(value, mergeKey) => executePatches({ ry: Math.max(0.01, value) }, 'Set ellipse radius Y', mergeKey)}
            />
          </div>
        </section>
      )}

      {sameType(nodes, 'polygon') && (
        <section className="property-section shape-readout">
          <h2>Polygon</h2>
          <span>Point count</span><output>{nodes.length === 1 ? nodes[0].points.length : 'Mixed'}</output>
        </section>
      )}

      {sameType(nodes, 'text') && (
        <section className="property-section text-properties">
          <h2>Text</h2>
          <label className="wide-property-field is-stacked">
            <span>Content</span>
            <textarea
              value={nodes.length === 1 ? nodes[0].text : ''}
              placeholder={nodes.length > 1 ? 'Mixed' : undefined}
              onChange={(event) => executePatches({ text: event.target.value }, 'Edit text', 'property-text-content')}
            />
          </label>
          <label className="wide-property-field">
            <span>Font</span>
            <input value={nodes[0].fontFamily} onChange={(event) => executePatches({ fontFamily: event.target.value }, 'Set font family', 'property-font-family')} />
          </label>
          <div className="property-grid">
            <NumericProperty
              fieldKey="font-size" label="Size" value={sharedValue(nodes.map((node) => node.fontSize))} min={1}
              onChange={(value, mergeKey) => executePatches({ fontSize: Math.max(1, value) }, 'Set font size', mergeKey)}
            />
            <NumericProperty
              fieldKey="font-weight" label="Weight" value={sharedValue(nodes.map((node) => node.fontWeight))} min={1} max={1000}
              onChange={(value, mergeKey) => executePatches({ fontWeight: Math.round(value) }, 'Set font weight', mergeKey)}
            />
          </div>
          <label className="wide-property-field">
            <span>Anchor</span>
            <select value={nodes[0].textAnchor} onChange={(event) => executePatches({ textAnchor: event.target.value as 'start' | 'middle' | 'end' }, 'Set text anchor')}>
              <option value="start">Start</option><option value="middle">Middle</option><option value="end">End</option>
            </select>
          </label>
        </section>
      )}
    </div>
  )
}
