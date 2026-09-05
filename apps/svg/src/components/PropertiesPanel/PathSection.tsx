import { useMemo } from 'react'
import { t } from '../../i18n'
import { moveAnchors, parseEditablePath, serializeEditablePath } from '../../engine/path-edit'
import type { AnchorKind, EditablePath, PathAnchor } from '../../engine/path-edit'
import { applyMatrix, getNodeWorldMatrix, invertMatrix } from '../../model/geometry'
import type { NodeId, Project, SceneNode } from '../../model/types'
import { SetNodePropsCommand } from '../../store/commands'
import { useDocumentStore } from '../../store/document'
import { useNodeEditStore } from '../../store/node-edit'
import type { AnchorSelection } from '../../store/node-edit'
import {
  addNodeBetweenSelectedAnchors,
  adjacentSelectedSegments,
  deleteSelectedAnchors,
  setSelectedAnchorKind,
  setSelectedSubpathsClosed,
} from '../../store/node-edit-actions'
import { Icon } from '../Icons'
import type { IconName } from '../Icons'
import { NumericProperty } from './fields'

const KINDS: Array<{ kind: AnchorKind; icon: IconName; labelKey: string }> = [
  { kind: 'corner', icon: 'anchorCorner', labelKey: 'nodeEdit.corner' },
  { kind: 'smooth', icon: 'anchorSmooth', labelKey: 'nodeEdit.smooth' },
  { kind: 'symmetric', icon: 'anchorSymmetric', labelKey: 'nodeEdit.symmetric' },
]

interface EditedPath {
  nodeId: NodeId
  path: EditablePath
}

interface ResolvedAnchor extends AnchorSelection {
  path: EditablePath
  anchor: PathAnchor
}

function resolveAnchor(paths: EditedPath[], selection: AnchorSelection): ResolvedAnchor | null {
  const edited = paths.find((candidate) => candidate.nodeId === selection.nodeId)
  const anchor = edited?.path.subpaths[selection.subpath]?.anchors[selection.index]
  return edited && anchor ? { ...selection, path: edited.path, anchor } : null
}

/**
 * The Path section: it replaces the geometry fields while the Node tool is
 * active. Kind, insert, delete and close/open are structural edits (they rewrite
 * the compatible `pathD` keyframes too); X and Y are a plain geometric edit and
 * therefore follow the playhead like an anchor drag.
 */
export function PathSection({ project, nodes }: { project: Project; nodes: SceneNode[] }) {
  const selected = useNodeEditStore((state) => state.selected)
  // Parsing is keyed by the path data so panel re-renders during a drag are cheap.
  const signature = nodes.map((node) => (node.type === 'path' ? `${node.id}:${node.d}` : '')).join('|')
  const { paths, unparsable } = useMemo<{ paths: EditedPath[]; unparsable: boolean }>(() => {
    const parsed: EditedPath[] = []
    let failed = false
    for (const node of nodes) {
      if (node.type !== 'path') continue
      const path = parseEditablePath(node.d)
      if (path) parsed.push({ nodeId: node.id, path })
      else failed = true
    }
    return { paths: parsed, unparsable: failed }
  }, [signature])

  const anchors = selected.flatMap((selection) => resolveAnchor(paths, selection) ?? [])
  const kinds = new Set(anchors.map((entry) => entry.anchor.kind))
  const activeKind = kinds.size === 1 ? [...kinds][0] : null
  const canAdd = paths.some((edited) => adjacentSelectedSegments(
    edited.path,
    anchors.filter((entry) => entry.nodeId === edited.nodeId),
  ).length > 0)

  // Close / Open reports the state of the first subpath holding a selected anchor.
  const firstSubpath = paths.flatMap((edited) => (
    edited.path.subpaths.flatMap((subpath, index) => (
      anchors.some((entry) => entry.nodeId === edited.nodeId && entry.subpath === index)
        ? [subpath]
        : []
    ))
  ))[0]

  const single = anchors.length === 1 ? anchors[0] : null
  const matrix = single ? getNodeWorldMatrix(project, single.nodeId) : null
  const documentPoint = single && matrix ? applyMatrix(matrix, single.anchor.point) : null

  const moveAnchorTo = (axis: 'x' | 'y', value: number, mergeKey: string) => {
    if (!single || !matrix || !documentPoint) return
    const inverse = invertMatrix(matrix)
    if (!inverse) return
    const target = applyMatrix(inverse, {
      x: axis === 'x' ? value : documentPoint.x,
      y: axis === 'y' ? value : documentPoint.y,
    })
    const moved = moveAnchors(
      single.path,
      [{ subpath: single.subpath, index: single.index }],
      { x: target.x - single.anchor.point.x, y: target.y - single.anchor.point.y },
    )
    const command = SetNodePropsCommand([single.nodeId], { d: serializeEditablePath(moved) })
    command.label = 'Move anchor'
    command.mergeKey = mergeKey
    useDocumentStore.getState().execute(command)
  }

  return (
    <section className="property-section shape-property-section path-node-section" aria-labelledby="path-node-heading">
      <h2 id="path-node-heading">{t('props.path')}</h2>
      {paths.length === 0
        ? (
            <p className="path-node-hint">
              {t(unparsable ? 'nodeEdit.hintUnparsable' : 'nodeEdit.hintSelectPath')}
            </p>
          )
        : (
            <>
              <div className="arrange-buttons path-node-kinds">
                {KINDS.map(({ kind, icon, labelKey }) => (
                  <button
                    key={kind}
                    type="button"
                    className={activeKind === kind ? 'is-active' : undefined}
                    disabled={anchors.length === 0}
                    aria-pressed={activeKind === kind}
                    aria-label={t(labelKey)}
                    title={t(labelKey)}
                    onClick={() => setSelectedAnchorKind(kind)}
                  >
                    <Icon name={icon} />
                  </button>
                ))}
              </div>
              <div className="path-node-actions">
                <button type="button" disabled={!canAdd} onClick={addNodeBetweenSelectedAnchors}>
                  {t('nodeEdit.addNode')}
                </button>
                <button type="button" disabled={anchors.length === 0} onClick={deleteSelectedAnchors}>
                  {t('nodeEdit.deleteNode')}
                </button>
                <button
                  type="button"
                  disabled={!firstSubpath}
                  onClick={() => setSelectedSubpathsClosed(!firstSubpath?.closed)}
                >
                  {t(firstSubpath?.closed ? 'nodeEdit.openPath' : 'nodeEdit.closePath')}
                </button>
              </div>
              <div className="property-grid">
                <NumericProperty
                  fieldKey="anchor-x"
                  label={t('props.x')}
                  value={documentPoint ? Number(documentPoint.x.toFixed(3)) : ''}
                  disabled={!documentPoint}
                  onChange={(value, mergeKey) => moveAnchorTo('x', value, mergeKey)}
                />
                <NumericProperty
                  fieldKey="anchor-y"
                  label={t('props.y')}
                  value={documentPoint ? Number(documentPoint.y.toFixed(3)) : ''}
                  disabled={!documentPoint}
                  onChange={(value, mergeKey) => moveAnchorTo('y', value, mergeKey)}
                />
              </div>
            </>
          )}
    </section>
  )
}
