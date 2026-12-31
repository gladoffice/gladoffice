<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  @component
  The Path section: it replaces the geometry fields while the Node tool is
  active. Kind, insert, delete and close/open are structural edits (they rewrite
  the compatible `pathD` keyframes too); X and Y are a plain geometric edit and
  therefore follow the playhead like an anchor drag.
-->
<script module lang="ts">
  import { untrack } from 'svelte'

  import { moveAnchors, parseEditablePath, serializeEditablePath } from '../../engine/path-edit'
  import type { AnchorKind, EditablePath, PathAnchor } from '../../engine/path-edit'
  import { applyMatrix, getNodeWorldMatrix, invertMatrix } from '../../model/geometry'
  import type { NodeId, Project, SceneNode } from '../../model/types'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import type { AnchorSelection } from '../../store/editor.svelte'
  import {
    addNodeBetweenSelectedAnchors,
    adjacentSelectedSegments,
    deleteSelectedAnchors,
    setSelectedAnchorKind,
    setSelectedSubpathsClosed,
  } from '../../store/node-edit-actions'
  import {
    breakableAnchor,
    breakAtSelectedAnchor,
    joinableAnchors,
    joinSelectedEnds,
    offsetSelectedPaths,
  } from '../../store/path-ops-actions'
  import { DEFAULT_MITER_LIMIT, OFFSET_JOINS, type OffsetJoin } from '../../engine/path-ops'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import Icon from '../Icon.svelte'
  import type { IconName } from '../Icon.svelte'
  import NumericProperty from './NumericProperty.svelte'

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

  function parsePaths(nodes: SceneNode[]): { paths: EditedPath[]; unparsable: boolean } {
    const paths: EditedPath[] = []
    let unparsable = false
    for (const node of nodes) {
      if (node.type !== 'path') continue
      const path = parseEditablePath(node.d)
      if (path) paths.push({ nodeId: node.id, path })
      else unparsable = true
    }
    return { paths, unparsable }
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor
  let { project, nodes }: { project: Project; nodes: SceneNode[] } = $props()
  const uid = $props.id()
  let offsetDistance = $state(4)
  let offsetJoin = $state<OffsetJoin>('round')
  let miterLimit = $state(DEFAULT_MITER_LIMIT)
  let offsetRefusal = $state<Awaited<ReturnType<typeof offsetSelectedPaths>>>(null)
  // a refusal is about the paths it was asked for: another selection clears it
  const selectionKey = $derived(nodes.map((node) => node.id).join('|'))
  $effect.pre(() => {
    void selectionKey
    offsetRefusal = null
  })

  // Parsing is keyed by the path data so panel updates during a drag stay cheap.
  const signature = $derived(
    nodes.map((node) => (node.type === 'path' ? `${node.id}:${node.d}` : '')).join('|'),
  )
  const parsed = $derived.by(() => {
    void signature
    return untrack(() => parsePaths(nodes))
  })
  const paths = $derived(parsed.paths)
  const anchors = $derived(
    editor.nodeEdit.selected.flatMap((selection) => resolveAnchor(paths, selection) ?? []),
  )
  const kinds = $derived(new Set(anchors.map((entry) => entry.anchor.kind)))
  const activeKind = $derived(kinds.size === 1 ? [...kinds][0] : null)
  const canAdd = $derived(
    paths.some(
      (edited) =>
        adjacentSelectedSegments(
          edited.path,
          anchors.filter((entry) => entry.nodeId === edited.nodeId),
        ).length > 0,
    ),
  )

  // Close / Open reports the state of the first subpath holding a selected anchor.
  const firstSubpath = $derived(
    paths.flatMap((edited) =>
      edited.path.subpaths.flatMap((subpath, index) =>
        anchors.some((entry) => entry.nodeId === edited.nodeId && entry.subpath === index)
          ? [subpath]
          : [],
      ),
    )[0],
  )

  const single = $derived(anchors.length === 1 ? anchors[0] : null)
  const canBreak = $derived(breakableAnchor(editor) !== null)
  const canJoin = $derived(joinableAnchors(editor) !== null)
  const matrix = $derived(single ? getNodeWorldMatrix(project, single.nodeId) : null)
  const documentPoint = $derived(single && matrix ? applyMatrix(matrix, single.anchor.point) : null)

  function moveAnchorTo(axis: 'x' | 'y', value: number, mergeKey: string) {
    if (!single || !matrix || !documentPoint) return
    const inverse = invertMatrix(matrix)
    if (!inverse) return
    const target = applyMatrix(inverse, {
      x: axis === 'x' ? value : documentPoint.x,
      y: axis === 'y' ? value : documentPoint.y,
    })
    const moved = moveAnchors(single.path, [{ subpath: single.subpath, index: single.index }], {
      x: target.x - single.anchor.point.x,
      y: target.y - single.anchor.point.y,
    })
    const command = SetNodePropsCommand(
      [single.nodeId],
      forAll({ d: serializeEditablePath(moved) }),
    )
    command.label = 'Move anchor'
    command.mergeKey = mergeKey
    editor.document.execute(command)
  }
</script>

<section
  class="property-section shape-property-section path-node-section"
  aria-labelledby="path-node-heading"
>
  <h2 id="path-node-heading">{t('props.path')}</h2>
  {#if paths.length === 0}
    <p class="path-node-hint">
      {t(parsed.unparsable ? 'nodeEdit.hintUnparsable' : 'nodeEdit.hintSelectPath')}
    </p>
  {:else}
    <div
      class="segmented-control path-node-kinds"
      role="group"
      aria-label={t('nodeEdit.pointType')}
    >
      {#each KINDS as { kind, icon, labelKey } (kind)}
        <button
          type="button"
          class={activeKind === kind ? 'is-active' : undefined}
          disabled={anchors.length === 0}
          aria-pressed={activeKind === kind}
          onclick={() => setSelectedAnchorKind(editor, kind)}
          ><Icon name={icon} /><span>{t(labelKey)}</span></button
        >
      {/each}
    </div>
    <div class="path-node-actions">
      <button
        type="button"
        disabled={!canAdd}
        title={canAdd ? undefined : t('nodeEdit.addNodeHint')}
        onclick={() => addNodeBetweenSelectedAnchors(editor)}>{t('nodeEdit.addNode')}</button
      >
      <button
        type="button"
        disabled={anchors.length === 0}
        onclick={() => deleteSelectedAnchors(editor)}>{t('nodeEdit.deleteNode')}</button
      >
      <button
        type="button"
        disabled={!firstSubpath}
        onclick={() => setSelectedSubpathsClosed(editor, !firstSubpath?.closed)}
        >{t(firstSubpath?.closed ? 'nodeEdit.openPath' : 'nodeEdit.closePath')}</button
      >
    </div>
    <!-- docs/spec/svg-effects.md, Path operations -->
    <div class="path-node-actions">
      <button
        type="button"
        disabled={!canBreak}
        title={canBreak ? undefined : t('nodeEdit.breakHint')}
        onclick={() => breakAtSelectedAnchor(editor)}>{t('nodeEdit.break')}</button
      >
      <button
        type="button"
        disabled={!canJoin}
        title={canJoin ? undefined : t('nodeEdit.joinHint')}
        onclick={() => joinSelectedEnds(editor)}>{t('nodeEdit.join')}</button
      >
    </div>
    <!-- Offset path: the whole selected paths, not their anchors -->
    <div class="property-grid path-offset">
      <NumericProperty
        fieldKey="offset-distance"
        label={t('nodeEdit.offsetDistance')}
        value={offsetDistance}
        min={-1000}
        max={1000}
        onChange={(value) => (offsetDistance = value)}
      />
      <div class="property-field">
        <span id="{uid}-offset-join">{t('nodeEdit.offsetJoin')}</span>
        <LazySelect
          labelledby="{uid}-offset-join"
          value={offsetJoin}
          options={OFFSET_JOINS.map((join) => ({
            value: join,
            label: t(`nodeEdit.offsetJoin.${join}`),
          }))}
          onchange={(event) => (offsetJoin = event.currentTarget.value as OffsetJoin)}
        />
      </div>
      {#if offsetJoin === 'miter'}
        <NumericProperty
          fieldKey="offset-miter-limit"
          label={t('nodeEdit.offsetMiterLimit')}
          value={miterLimit}
          min={1}
          max={100}
          step={0.5}
          suffix=""
          onChange={(value) => (miterLimit = value)}
        />
      {/if}
    </div>
    <div class="path-node-actions">
      <button
        type="button"
        class="path-offset-apply"
        disabled={offsetDistance === 0}
        onclick={async () => {
          offsetRefusal = await offsetSelectedPaths(editor, offsetDistance, {
            join: offsetJoin,
            miterLimit,
          })
        }}>{t('nodeEdit.offset')}</button
      >
    </div>
    {#if offsetRefusal}
      <p class="path-node-hint path-offset-refused" role="status">
        {t(`nodeEdit.offsetRefused.${offsetRefusal.reason}`, { name: offsetRefusal.name })}
      </p>
    {/if}
    <div class="property-grid">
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
  {/if}
</section>
