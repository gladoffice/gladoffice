<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { ikSettingsAt, isBoneDescendant, validIk } from '../../bones/pose'
  import type { BoneId } from '../../model/types'
  import { deleteBone, setIkSetting } from '../../store/bone-actions'
  import {
    RemoveIkCommand,
    RenameBoneCommand,
    ReparentBoneCommand,
  } from '../../store/bone-commands'
  import { msg } from '../../i18n'
  import '../../i18n/en-late'
  import { getEditor } from '../../store/editor.svelte'
  import Icon, { NODE_ICONS } from '../Icon.svelte'
  import { autoRigNames, AutoRigCommand } from '../../library/auto-rig'
  import { motionsFor } from '../../library/motion'
  import MotionMenu from './MotionMenu.svelte'
  import { boneEntries, boneParts } from './tree'
  import { isComposing } from '@gladoffice/ui/composing'
  import { keepFocus } from '@gladoffice/ui/keep-focus'

  /**
   * The Bones tab (docs/spec/svg-bones.md, Editing): the bone tree with rename, reparent by
   * drag and Delete, each bone's attached parts under it (a click selects the part), then
   * the IK constraints with a bend toggle and a remove button each.
   */
  const editor = getEditor()
  const { t } = editor

  const project = $derived(editor.document.project)
  const entries = $derived(boneEntries(project))
  const parts = $derived(boneParts(project))
  const selectedParts = $derived(new Set(editor.selection.selectedIds))
  const selectedId = $derived(editor.selection.selectedBoneId)
  const constraints = $derived(project.ik ?? [])
  const motions = $derived(motionsFor(project))
  const names = $derived(entries.length ? { found: [], missing: [] } : autoRigNames(project))
  const targetIds = $derived(new Set(validIk(project).map((constraint) => constraint.targetId)))
  // the bend shown: the constraint's own in Design mode, the keyed one at the playhead in Animate
  const bendTime = $derived(editor.mode.mode === 'design' ? null : editor.playback.currentTime)
  let renaming = $state<{ id: BoneId; value: string } | null>(null)
  let draggedId = $state<BoneId | null>(null)
  let dropId = $state<BoneId | null>(null)
  let tree = $state<HTMLDivElement>()
  // the row that takes Tab focus: the selected bone, else the first
  const focusId = $derived(
    entries.some((entry) => entry.bone.id === selectedId) ? selectedId : entries[0]?.bone.id,
  )

  function commitRename(input: string) {
    if (!renaming) return
    const value = input.trim()
    if (value && project.bones?.[renaming.id]?.name !== value)
      editor.document.execute(RenameBoneCommand(renaming.id, value))
    renaming = null
  }

  async function focusRow(id: BoneId) {
    editor.selection.selectBone(id)
    await tick()
    const rows = tree?.querySelectorAll<HTMLElement>('[data-bone-row]') ?? []
    ;[...rows].find((row) => row.dataset.boneRow === id)?.focus()
  }

  function onRowKeyDown(event: KeyboardEvent, id: BoneId) {
    const index = entries.findIndex((entry) => entry.bone.id === id)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      const next = entries[index + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) void focusRow(next.bone.id)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      const next = event.key === 'Home' ? entries[0] : entries.at(-1)
      if (next) void focusRow(next.bone.id)
    } else if (event.key === 'F2') {
      event.preventDefault()
      event.stopPropagation()
      renaming = { id, value: project.bones?.[id]?.name ?? '' }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      const neighbour = entries[index + 1] ?? entries[index - 1]
      deleteBone(editor, id)
      if (neighbour && editor.document.project.bones?.[neighbour.bone.id])
        void focusRow(neighbour.bone.id)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      editor.selection.selectBone(id)
    }
  }

  /** A bone never goes under itself or its own descendant. */
  function canDropOn(id: BoneId | null): boolean {
    if (!draggedId) return false
    if (id === null) return project.bones?.[draggedId]?.parentId !== null
    return id !== draggedId && !isBoneDescendant(project, id, draggedId)
  }

  function onDragOver(event: DragEvent, id: BoneId | null) {
    if (!draggedId) return
    if (!canDropOn(id)) {
      // not cancelled: the browser shows the not-allowed cursor
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
      dropId = null
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    dropId = id
  }

  function onDrop(event: DragEvent, id: BoneId | null) {
    event.preventDefault()
    event.stopPropagation()
    if (draggedId && canDropOn(id)) {
      editor.document.execute(ReparentBoneCommand(draggedId, id))
      editor.selection.selectBone(draggedId)
    }
    draggedId = null
    dropId = null
  }

  function rigByNames() {
    if (names.missing.length)
      editor.showToast(msg('bones.autoRigMissing', { names: names.missing.join(', ') }), 'error')
    else editor.document.execute(AutoRigCommand())
  }

  function boneName(id: BoneId): string {
    return project.bones?.[id]?.name ?? id
  }
</script>

<div
  class="layers-panel bones-panel"
  {@attach (list) =>
    keepFocus(
      list,
      list.closest('.gladoffice-svg')?.querySelector<HTMLElement>('.canvas-viewport') ?? undefined,
    )}
>
  {#if entries.length === 0}
    <div class="empty-panel">
      <span>{t('bones.empty')}</span>
      {#if editor.mode.mode !== 'design'}
        <!-- the disabled Bone tool's tooltip, where its bones would be -->
        <span
          >{t('bones.toolDesignOnly', {
            tool: t('bones.tool'),
            shortcut: t('bones.toolKey'),
          })}</span
        >
      {/if}
      {#if names.found.length > 2}
        <button
          type="button"
          data-command="svg.bones.autoRig"
          title={t('bones.autoRigHint')}
          onclick={rigByNames}>{t('bones.autoRig')}</button
        >
      {/if}
    </div>
  {:else}
    <!-- Dropping on the empty part of the tree makes the bone a root bone. -->
    <div
      class="layers-tree bones-tree"
      role="tree"
      aria-label={t('bones.treeLabel')}
      tabindex="-1"
      bind:this={tree}
      ondragover={(event) => {
        if (event.target === event.currentTarget) onDragOver(event, null)
      }}
      ondrop={(event) => {
        if (event.target === event.currentTarget) onDrop(event, null)
      }}
    >
      {#each entries as { bone, depth } (bone.id)}
        <div
          class={[
            'layer-row',
            'bone-row',
            selectedId === bone.id && 'is-selected',
            dropId === bone.id && 'is-drop-inside',
            draggedId === bone.id && 'is-dragging',
          ]}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={selectedId === bone.id}
          aria-label={bone.name}
          tabindex={focusId === bone.id ? 0 : -1}
          data-bone-row={bone.id}
          style:--svg-layer-depth={depth}
          draggable={renaming?.id !== bone.id}
          onclick={() => editor.selection.selectBone(bone.id)}
          ondblclick={() => {
            renaming = { id: bone.id, value: bone.name }
          }}
          onkeydown={(event) => {
            if (event.target === event.currentTarget) onRowKeyDown(event, bone.id)
          }}
          ondragstart={(event) => {
            draggedId = bone.id
            if (event.dataTransfer) {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', bone.id)
            }
          }}
          ondragend={() => {
            draggedId = null
            dropId = null
          }}
          ondragover={(event) => onDragOver(event, bone.id)}
          ondrop={(event) => onDrop(event, bone.id)}
        >
          <span class="layer-type-icon" aria-hidden="true"><Icon name="bone" /></span>
          {#if renaming?.id === bone.id}
            <input
              class="layer-name-input"
              aria-label={t('bones.name')}
              value={renaming.value}
              onclick={(event) => event.stopPropagation()}
              onblur={(event) => commitRename(event.currentTarget.value)}
              onkeydown={(event) => {
                event.stopPropagation()
                if (isComposing(event)) return
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') renaming = null
              }}
              {@attach (input) => input.focus()}
            />
          {:else}
            <span class="layer-name">{bone.name}</span>
          {/if}
          {#if targetIds.has(bone.id)}
            <span class="bone-target-mark" title={t('bones.ikTarget')}>{t('bones.ikTarget')}</span>
          {/if}
        </div>
        {#each parts.get(bone.id) ?? [] as partId (partId)}
          {@const node = project.nodes[partId]}
          <div
            class={['layer-row', 'bone-part-row', selectedParts.has(partId) && 'is-selected']}
            role="treeitem"
            aria-level={depth + 2}
            aria-selected={selectedParts.has(partId)}
            aria-label={node.name}
            tabindex="-1"
            data-part-row={partId}
            style:--svg-layer-depth={depth + 1}
            onclick={() => editor.selection.select([partId])}
            onkeydown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                editor.selection.select([partId])
              }
            }}
          >
            <span class="layer-type-icon" aria-hidden="true"
              ><Icon name={NODE_ICONS[node.type]} /></span
            >
            <span class="layer-name">{node.name}</span>
          </div>
        {/each}
      {/each}
    </div>
    <div class="bones-actions">
      {#if motions.length > 0}
        <MotionMenu {motions} />
      {/if}
      <button
        type="button"
        data-command="svg.bones.delete"
        disabled={!selectedId}
        onclick={() => {
          if (selectedId) deleteBone(editor, selectedId)
        }}>{t('bones.delete')}</button
      >
    </div>
  {/if}

  {#if constraints.length > 0}
    <section class="bones-ik" aria-labelledby="bones-ik-heading">
      <h2 id="bones-ik-heading">{t('bones.ikHeading')}</h2>
      <ul>
        {#each constraints as constraint (constraint.id)}
          {@const bend = ikSettingsAt(project, constraint, bendTime).bend}
          <li class="bones-ik-row">
            <span class="layer-name" title={constraint.boneIds.map(boneName).join(' › ')}
              >{constraint.name}</span
            >
            <button
              class={['layer-toggle', bend < 0 && 'is-on']}
              type="button"
              aria-label={t('bones.flipBendNamed', { name: constraint.name })}
              aria-pressed={bend < 0}
              title={t('bones.flipBendHint')}
              disabled={constraint.boneIds.length < 2}
              onclick={() => setIkSetting(editor, constraint.id, 'ikBend', -bend)}
              ><Icon name="loop" /></button
            >
            <button
              class="layer-toggle is-on"
              type="button"
              aria-label={t('bones.removeIkNamed', { name: constraint.name })}
              title={t('bones.removeIk')}
              onclick={() => editor.document.execute(RemoveIkCommand(constraint.id))}
              ><Icon name="close" /></button
            >
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
