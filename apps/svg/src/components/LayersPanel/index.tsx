import { useEffect, useRef, useState } from 'react'
import type { DragEvent, MouseEvent } from 'react'
import { t } from '../../i18n'
import { findParentId } from '../../model/geometry'
import type { NodeId, Project, SceneNode } from '../../model/types'
import { SetNodePropsCommand } from '../../store/commands'
import { useDocumentStore } from '../../store/document'
import {
  deleteSelection,
  duplicateSelection,
  groupSelection,
  ungroupSelection,
} from '../../store/editor-actions'
import { useSelectionStore } from '../../store/selection'
import { ReorderCommand } from '../../store/structure-commands'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'

interface ContextMenuState {
  x: number
  y: number
  nodeId: NodeId
}

interface DropTarget {
  nodeId: NodeId
  position: 'before' | 'inside' | 'after'
}

const ICONS: Record<SceneNode['type'], IconName> = {
  group: 'group', rect: 'rect', ellipse: 'ellipse', line: 'line', polygon: 'polygon',
  path: 'path', text: 'text', image: 'image', foreign: 'foreign',
}

function destinationForDrop(project: Project, draggedId: NodeId, drop: DropTarget) {
  const target = project.nodes[drop.nodeId]
  if (!target) return null
  if (drop.position === 'inside' && target.type === 'group') {
    return { parentId: target.id, index: target.children.filter((id) => id !== draggedId).length }
  }
  const parentId = findParentId(project, target.id)
  const parent = parentId ? project.nodes[parentId] : null
  const siblings = parent?.type === 'group' ? parent.children : project.rootIds
  const withoutDragged = siblings.filter((id) => id !== draggedId)
  const targetIndex = withoutDragged.indexOf(target.id)
  if (targetIndex < 0) return null
  return {
    parentId,
    index: drop.position === 'before' ? targetIndex + 1 : targetIndex,
  }
}

export function LayersPanel() {
  const project = useDocumentStore((state) => state.project)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const [collapsed, setCollapsed] = useState<Set<NodeId>>(new Set())
  const [renaming, setRenaming] = useState<{ id: NodeId; value: string } | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [draggedId, setDraggedId] = useState<NodeId | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!contextMenu) return
    const close = (event: PointerEvent) => {
      if (!panelRef.current?.querySelector('.layer-context-menu')?.contains(event.target as Node)) {
        setContextMenu(null)
      }
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [contextMenu])

  const selectLayer = (id: NodeId, event: MouseEvent) => {
    if (event.shiftKey) {
      useSelectionStore.getState().select(
        selectedIds.includes(id) ? selectedIds.filter((selectedId) => selectedId !== id) : [...selectedIds, id],
      )
    } else {
      useSelectionStore.getState().select([id])
    }
  }

  const commitRename = () => {
    if (!renaming) return
    const value = renaming.value.trim()
    if (value && project.nodes[renaming.id]?.name !== value) {
      const command = SetNodePropsCommand([renaming.id], { name: value })
      command.label = 'Rename layer'
      useDocumentStore.getState().execute(command)
    }
    setRenaming(null)
  }

  const updateDropTarget = (event: DragEvent, node: SceneNode) => {
    if (!draggedId || draggedId === node.id) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const bounds = event.currentTarget.getBoundingClientRect()
    const ratio = bounds.height === 0 ? 0.5 : (event.clientY - bounds.top) / bounds.height
    const position = node.type === 'group' && ratio >= 0.25 && ratio <= 0.75
      ? 'inside'
      : ratio < 0.5 ? 'before' : 'after'
    setDropTarget({ nodeId: node.id, position })
  }

  const performDrop = (event: DragEvent) => {
    event.preventDefault()
    if (!draggedId || !dropTarget) return
    const destination = destinationForDrop(project, draggedId, dropTarget)
    if (destination) {
      useDocumentStore.getState().execute(ReorderCommand(draggedId, destination.parentId, destination.index))
      useSelectionStore.getState().select([draggedId])
    }
    setDraggedId(null)
    setDropTarget(null)
  }

  const renderRow = (id: NodeId, depth: number, ancestors: Set<NodeId>): React.ReactNode => {
    const node = project.nodes[id]
    if (!node || ancestors.has(id)) return null
    const isGroup = node.type === 'group'
    const isCollapsed = collapsed.has(id)
    const isSelected = selectedIds.includes(id)
    const nextAncestors = new Set(ancestors).add(id)
    const drop = dropTarget?.nodeId === id ? dropTarget.position : null

    return (
      <div className="layer-branch" key={id}>
        <div
          className={`layer-row${isSelected ? ' is-selected' : ''}${drop ? ` is-drop-${drop}` : ''}${draggedId === id ? ' is-dragging' : ''}`}
          style={{ '--layer-depth': depth } as React.CSSProperties}
          draggable={renaming?.id !== id}
          onClick={(event) => selectLayer(id, event)}
          onDoubleClick={() => setRenaming({ id, value: node.name })}
          onContextMenu={(event) => {
            event.preventDefault()
            if (!selectedIds.includes(id)) useSelectionStore.getState().select([id])
            setContextMenu({ x: event.clientX, y: event.clientY, nodeId: id })
          }}
          onDragStart={(event) => {
            setDraggedId(id)
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', id)
          }}
          onDragEnd={() => {
            setDraggedId(null)
            setDropTarget(null)
          }}
          onDragOver={(event) => updateDropTarget(event, node)}
          onDrop={performDrop}
        >
          {isGroup ? (
            <button
              className="layer-disclosure"
              type="button"
              aria-label={t(isCollapsed ? 'layers.expand' : 'layers.collapse', { name: node.name })}
              title={t(isCollapsed ? 'layers.expand' : 'layers.collapse', { name: node.name })}
              onClick={(event) => {
                event.stopPropagation()
                setCollapsed((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }}
            >
              <Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} />
            </button>
          ) : <span className="layer-disclosure" />}
          <span className="layer-type-icon" aria-hidden="true"><Icon name={ICONS[node.type]} /></span>
          {renaming?.id === id ? (
            <input
              className="layer-name-input"
              aria-label={t('layers.name')}
              autoFocus
              value={renaming.value}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setRenaming({ id, value: event.target.value })}
              onBlur={commitRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            // Foreign layers show the preserved tag so they stay identifiable.
            <span className="layer-name" title={node.type === 'foreign' ? node.tag : undefined}>
              {node.name}
            </span>
          )}
          <button
            className={`layer-toggle${node.visible ? ' is-on' : ''}`}
            type="button"
            aria-label={t(node.visible ? 'layers.hideNamed' : 'layers.showNamed', { name: node.name })}
            title={t(node.visible ? 'layers.hide' : 'layers.show')}
            onClick={(event) => {
              event.stopPropagation()
              const command = SetNodePropsCommand([id], { visible: !node.visible })
              command.label = node.visible ? 'Hide layer' : 'Show layer'
              useDocumentStore.getState().execute(command)
            }}
          >
            <Icon name={node.visible ? 'eye' : 'eyeOff'} />
          </button>
          <button
            className={`layer-toggle${node.locked ? ' is-on' : ''}`}
            type="button"
            aria-label={t(node.locked ? 'layers.unlockNamed' : 'layers.lockNamed', { name: node.name })}
            title={t(node.locked ? 'layers.unlock' : 'layers.lock')}
            onClick={(event) => {
              event.stopPropagation()
              const command = SetNodePropsCommand([id], { locked: !node.locked })
              command.label = node.locked ? 'Unlock layer' : 'Lock layer'
              useDocumentStore.getState().execute(command)
            }}
          >
            <Icon name={node.locked ? 'lock' : 'unlock'} />
          </button>
        </div>
        {isGroup && !isCollapsed && [...node.children].reverse().map((childId) => renderRow(childId, depth + 1, nextAncestors))}
      </div>
    )
  }

  const contextNode = contextMenu ? project.nodes[contextMenu.nodeId] : null

  return (
    <div
      className="layers-panel"
      ref={panelRef}
      onDragOver={(event) => {
        if (event.target !== event.currentTarget || !draggedId) return
        event.preventDefault()
      }}
      onDrop={(event) => {
        if (event.target !== event.currentTarget || !draggedId) return
        event.preventDefault()
        useDocumentStore.getState().execute(ReorderCommand(draggedId, null, project.rootIds.length))
        setDraggedId(null)
      }}
    >
      <div className="layers-heading">
        <span>{t('layers.rootCount', { count: project.rootIds.length })}</span>
        <span>{t('layers.orderHint')}</span>
      </div>
      <div className="layers-tree" role="tree" aria-label={t('layers.documentLayers')}>
        {[...project.rootIds].reverse().map((id) => renderRow(id, 0, new Set()))}
      </div>
      {project.rootIds.length === 0 && (
        <div className="empty-panel"><p>{t('layers.noLayers')}</p><span>{t('layers.noLayersHint')}</span></div>
      )}
      {contextMenu && contextNode && (
        <div
          className="layer-context-menu"
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button type="button" role="menuitem" onClick={() => { duplicateSelection(); setContextMenu(null) }}>{t('menu.edit.duplicate')}</button>
          <button className="is-danger" type="button" role="menuitem" onClick={() => { deleteSelection(); setContextMenu(null) }}>{t('menu.edit.delete')}</button>
          <div role="separator" />
          <button type="button" role="menuitem" onClick={() => { groupSelection(); setContextMenu(null) }}>{t('menu.edit.group')}</button>
          <button
            type="button"
            role="menuitem"
            disabled={contextNode.type !== 'group' && !selectedIds.some((id) => project.nodes[id]?.type === 'group')}
            onClick={() => { ungroupSelection(); setContextMenu(null) }}
          >
            {t('menu.edit.ungroup')}
          </button>
        </div>
      )}
    </div>
  )
}
