import { useRef } from 'react'
import { getNodeWorldBBox } from '../../model/geometry'
import type { Project, SceneNode } from '../../model/types'
import { SetNodePropsCommand } from '../../store/commands'
import type { NodePropsPatch } from '../../store/commands'
import { useDocumentStore } from '../../store/document'
import { useSelectionStore } from '../../store/selection'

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

let propertyEditSequence = 0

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

function dimensionPatch(
  project: Project,
  node: SceneNode,
  axis: 'width' | 'height',
  value: number,
): NodePropsPatch {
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
  return values.every((value) => Math.abs(value - values[0]) < 0.0001)
    ? rounded(values[0])
    : ''
}

function NumericProperty({
  definition,
  value,
  onChange,
}: {
  definition: FieldDefinition
  value: number | ''
  onChange: (value: number, mergeKey: string) => void
}) {
  const mergeKey = useRef('')
  return (
    <label className="property-field">
      <span>{definition.label}</span>
      <span className="property-input-wrap">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          min={definition.min}
          max={definition.name === 'opacity' ? 100 : undefined}
          step={definition.step}
          placeholder={value === '' ? 'Mixed' : undefined}
          onFocus={() => {
            propertyEditSequence += 1
            mergeKey.current = `property-${definition.name}-${propertyEditSequence}`
          }}
          onChange={(event) => {
            if (event.target.value === '') return
            const nextValue = Number(event.target.value)
            if (!Number.isFinite(nextValue)) return
            if (!mergeKey.current) {
              propertyEditSequence += 1
              mergeKey.current = `property-${definition.name}-${propertyEditSequence}`
            }
            onChange(nextValue, mergeKey.current)
          }}
        />
        {definition.suffix && <span className="property-suffix">{definition.suffix}</span>}
      </span>
    </label>
  )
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

  const changeField = (field: FieldName, value: number, mergeKey: string) => {
    const patches = Object.fromEntries(
      nodes.map((node) => [node.id, patchForField(project, node, field, value)]),
    )
    const command = SetNodePropsCommand(selectedIds, patches)
    command.mergeKey = mergeKey
    command.label = `Set ${field}`
    useDocumentStore.getState().execute(command)
  }

  return (
    <div className="properties-panel">
      <div className="selection-summary">
        <strong>{nodes.length === 1 ? nodes[0].name : `${nodes.length} objects`}</strong>
        <span>{nodes.length === 1 ? nodes[0].type : 'Multiple selection'}</span>
      </div>
      <section className="property-section" aria-labelledby="transform-properties-heading">
        <h2 id="transform-properties-heading">Transform</h2>
        <div className="property-grid">
          {FIELDS.map((definition) => (
            <NumericProperty
              key={definition.name}
              definition={definition}
              value={sharedValue(nodes.map((node) => fieldValue(project, node, definition.name)))}
              onChange={(value, mergeKey) => changeField(definition.name, value, mergeKey)}
            />
          ))}
        </div>
      </section>
    </div>
  )
}
