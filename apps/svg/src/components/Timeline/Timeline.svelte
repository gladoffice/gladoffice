<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { menuAt, submenuOf } from '@gladoffice/ui/menu-position'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { EASING_PRESETS } from '../../engine/easing'

  import { ikBoneIds } from '../../bones/pose'
  import type {
    AnimTrack,
    Bone,
    Easing,
    EasingPresetName,
    NodeId,
    Project,
    SceneNode,
  } from '../../model/types'
  import { PasteKeyframesCommand } from '../../store/timeline-commands'
  import type { KeyframeClipboardItem } from '../../store/timeline-commands'
  import {
    MoveKeyframesCommand,
    RemoveKeyframesCommand,
    SetKeyframeEasingCommand,
  } from '../../store/track-commands'
  import { coarsePointer } from '../../hooks/coarse-pointer'
  import { isEditableTarget } from '@gladoffice/ui/editable-target'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { curveEditor } from '../../lazy-parts'
  import { boneEntries } from '../BonesPanel/tree'
  import Icon, { NODE_ICONS } from '../Icon.svelte'
  import {
    findKeyframe,
    getTimelineTickSpacing,
    snapKeyframeDelta,
    TIMELINE_MIN_HEIGHT,
    timelineHeight,
  } from './helpers'
  import TimeRuler from './TimeRuler.svelte'
  import TransportBar from './TransportBar.svelte'

  /** The label column's width before the CSS is read (`--svg-timeline-label-width`) */
  const DEFAULT_LABEL_WIDTH = 264
  const RULER_HEIGHT = 24
  // the rows' CSS height: 28 px, 44 px with a coarse pointer (docs/spec/svg-editor.md, Look)
  const pointer = coarsePointer()
  const rowHeight = $derived(pointer.current ? 44 : 28)
  const TIME_ORIGIN = 12
  /** The transport bar (--toolbar-height, its 44 px buttons with a coarse pointer), the
   *  dock's top border and a sideways scrollbar */
  const dockChromeHeight = $derived((pointer.current ? 44 : 40) + 1 + 10)
  /** One arrow-key step on the resize edge */
  const RESIZE_STEP = 16
  const MIN_PIXELS_PER_SECOND = 40
  const MAX_PIXELS_PER_SECOND = 1200
  const PRESET_NAMES = Object.keys(EASING_PRESETS) as EasingPresetName[]

  interface LayerEntry {
    node: SceneNode
    depth: number
  }

  type TimelineRow =
    | { kind: 'layer'; node: SceneNode; depth: number }
    | { kind: 'track'; node: SceneNode; depth: number; track: AnimTrack }
    | { kind: 'bone'; bone: Bone; depth: number }
    | { kind: 'boneTrack'; bone: Bone; depth: number; track: AnimTrack }

  interface MarqueeState {
    pointerId: number
    start: { x: number; y: number }
    current: { x: number; y: number }
    additive: boolean
  }

  interface ContextMenuState {
    x: number
    y: number
    keyframeId: string
  }

  interface DragState {
    pointerId: number
    startClientX: number
    ids: string[]
    selectedTimes: number[]
    otherTimes: number[]
    minTime: number
    maxTime: number
    lastDelta: number
    moved: boolean
    collapseOnClick: boolean
    clickedId: string
    mergeKey: string
  }

  let keyframeDragSequence = 0

  function layerEntries(project: Project): LayerEntry[] {
    const entries: LayerEntry[] = []
    const visit = (id: NodeId, depth: number, ancestors: Set<NodeId>) => {
      const node = project.nodes[id]
      if (!node || ancestors.has(id)) return
      entries.push({ node, depth })
      if (node.type !== 'group') return
      const nextAncestors = new Set(ancestors).add(id)
      ;[...node.children].reverse().forEach((childId) => visit(childId, depth + 1, nextAncestors))
    }
    ;[...project.rootIds].reverse().forEach((id) => visit(id, 0, new Set()))
    return entries
  }

  function animationTimes(project: Project, node: SceneNode): number[] {
    const nodeIds = new Set<NodeId>()
    const visit = (id: NodeId, ancestors: Set<NodeId>) => {
      if (ancestors.has(id)) return
      const current = project.nodes[id]
      if (!current) return
      nodeIds.add(id)
      if (current.type !== 'group') return
      const nextAncestors = new Set(ancestors).add(id)
      current.children.forEach((childId) => visit(childId, nextAncestors))
    }
    visit(node.id, new Set())
    return [
      ...new Set(
        project.tracks
          .filter((track) => nodeIds.has(track.nodeId))
          .flatMap((track) => track.keyframes.map((keyframe) => keyframe.time)),
      ),
    ].sort((a, b) => a - b)
  }

  function normalizedBox(marquee: MarqueeState) {
    return {
      x: Math.min(marquee.start.x, marquee.current.x),
      y: Math.min(marquee.start.y, marquee.current.y),
      width: Math.abs(marquee.current.x - marquee.start.x),
      height: Math.abs(marquee.current.y - marquee.start.y),
    }
  }

  function intersects(
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ): boolean {
    return (
      a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
    )
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const CurveEditor = $derived(editor.timeline.curves ? curveEditor.need() : undefined)
  const { t } = editor

  function presetLabel(name: EasingPresetName): string {
    return t(`easing.${name}`)
  }

  function easingLabel(easing: Easing): string {
    if (easing.kind === 'linear') return t('easing.linear')
    if (easing.kind === 'hold') return t('easing.hold')
    if (easing.kind === 'preset') return presetLabel(easing.name)
    return t('easing.customBezier')
  }

  function propertyLabel(property: AnimTrack['property']): string {
    return t(`timeline.property.${property}`)
  }
  const project = $derived(editor.document.project)
  const currentTime = $derived(editor.playback.currentTime)
  const selectedNodeIds = $derived(editor.selection.selectedIds)
  const selectedKeyframeIds = $derived(editor.timeline.selectedKeyframeIds)
  const expandedNodeIds = $derived(editor.timeline.expandedNodeIds)
  const expandedBoneIds = $derived(editor.timeline.expandedBoneIds)
  const selectedBoneId = $derived(editor.selection.selectedBoneId)
  const ikDriven = $derived(ikBoneIds(project))
  let scroll = $state<HTMLDivElement>()
  let content = $state<HTMLDivElement>()
  let contextMenuElement = $state<HTMLDivElement>()
  let clipboard: KeyframeClipboardItem[] = []
  let drag: DragState | null = null
  let pixelsPerSecond = $state(313.333)
  let viewportWidth = $state(0)
  /** The label column's width, from the stylesheet: the phone layout narrows it. */
  let labelWidth = $state(DEFAULT_LABEL_WIDTH)
  let scrollLeft = $state(0)
  let marquee = $state.raw<MarqueeState | null>(null)
  let contextMenu = $state.raw<ContextMenuState | null>(null)
  let easingSubmenuOpen = $state(false)
  let easingTrigger = $state<HTMLButtonElement>()
  let easingEditor = $state.raw<{ ids: string[]; x: number; y: number } | null>(null)
  let pointerFocused = $state(false)

  const entries = $derived(layerEntries(project))
  const rows = $derived([
    ...entries.flatMap(({ node, depth }): TimelineRow[] => {
      const result: TimelineRow[] = [{ kind: 'layer', node, depth }]
      if (!expandedNodeIds.includes(node.id)) return result
      return [
        ...result,
        ...project.tracks
          .filter((track) => track.boneId === undefined && track.nodeId === node.id)
          .map((track): TimelineRow => ({ kind: 'track', node, depth: depth + 1, track })),
      ]
    }),
    // bones below the layers, as the Bones panel lists them (docs/spec/svg-bones.md, Timeline)
    ...boneEntries(project).flatMap(({ bone, depth }): TimelineRow[] => {
      const result: TimelineRow[] = [{ kind: 'bone', bone, depth }]
      if (!expandedBoneIds.includes(bone.id)) return result
      return [
        ...result,
        ...project.tracks
          .filter((track) => track.boneId === bone.id)
          .map((track): TimelineRow => ({ kind: 'boneTrack', bone, depth: depth + 1, track })),
      ]
    }),
  ])

  // selecting a bone shows its rows
  $effect(() => {
    if (selectedBoneId && project.tracks.some((track) => track.boneId === selectedBoneId))
      editor.timeline.revealBone(selectedBoneId)
  })

  function boneTimes(boneId: string): number[] {
    return [
      ...new Set(
        project.tracks
          .filter((track) => track.boneId === boneId)
          .flatMap((track) => track.keyframes.map((keyframe) => keyframe.time)),
      ),
    ].sort((a, b) => a - b)
  }

  // "No keyframes yet" shows once, in the first layer or bone row without keys
  const firstUnkeyedRow = $derived.by(() => {
    if (project.tracks.length === 0) return null
    const row = rows.find((candidate) =>
      candidate.kind === 'layer'
        ? animationTimes(project, candidate.node).length === 0
        : candidate.kind === 'bone' && boneTimes(candidate.bone.id).length === 0,
    )
    return row ? rowKey(row) : null
  })

  function rowKey(row: TimelineRow): string {
    if (row.kind === 'layer') return `node-${row.node.id}`
    if (row.kind === 'bone') return `bone-${row.bone.id}`
    return `track-${row.track.id}`
  }
  const timeViewportWidth = $derived(Math.max(0, viewportWidth - labelWidth))
  const timeWidth = $derived(
    Math.max(timeViewportWidth, TIME_ORIGIN + (project.duration * pixelsPerSecond) / 1000),
  )
  const contentHeight = $derived(RULER_HEIGHT + rows.length * rowHeight)
  const minorTickPixels = $derived(
    (getTimelineTickSpacing(pixelsPerSecond).minorMs * pixelsPerSecond) / 1000,
  )
  const contextTargets = $derived(
    contextMenu
      ? selectedKeyframeIds.includes(contextMenu.keyframeId)
        ? selectedKeyframeIds
        : [contextMenu.keyframeId]
      : [],
  )
  const marqueeBox = $derived(marquee ? normalizedBox(marquee) : null)

  // The dock is as tall as its rows, within a third of the editor, or as the user dragged
  // it (docs/spec/svg-editor.md, Editing and animation: Fits a laptop).
  let dock = $state<HTMLElement>()
  let editorHeight = $state(0)
  const dockHeight = $derived(
    timelineHeight(dockChromeHeight + contentHeight, editorHeight, editor.timeline.height),
  )
  const maxDockHeight = $derived(timelineHeight(0, editorHeight, Number.POSITIVE_INFINITY))
  let resize: { pointerId: number; startY: number; startHeight: number } | null = null

  $effect(() => {
    const root = dock?.parentElement
    if (!root) return
    const update = () => {
      editorHeight = root.clientHeight
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(root)
    return () => observer.disconnect()
  })

  function resizeTo(height: number): void {
    editor.timeline.setHeight(timelineHeight(0, editorHeight, height))
  }

  $effect(() => {
    if (!scroll) return
    const element = scroll
    const update = () => {
      viewportWidth = element.clientWidth
      const width = Number.parseFloat(
        getComputedStyle(element).getPropertyValue('--svg-timeline-label-width'),
      )
      labelWidth = Number.isFinite(width) ? width : DEFAULT_LABEL_WIDTH
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  })

  $effect(() => {
    const validIds = new Set(
      project.tracks.flatMap((track) => track.keyframes.map((keyframe) => keyframe.id)),
    )
    const next = selectedKeyframeIds.filter((id) => validIds.has(id))
    if (next.length !== selectedKeyframeIds.length) editor.timeline.selectKeyframes(next)
  })

  $effect(() => {
    if (!contextMenu) return
    return onPressOutside(
      () => contextMenuElement,
      () => {
        contextMenu = null
        easingSubmenuOpen = false
      },
      { capture: false },
    )
  })

  function timeX(time: number): number {
    return TIME_ORIGIN + (time * pixelsPerSecond) / 1000
  }

  function pointInRows(event: PointerEvent): { x: number; y: number } {
    const bounds = content?.getBoundingClientRect()
    if (!bounds) return { x: 0, y: 0 }
    return {
      x: event.clientX - bounds.left - labelWidth,
      y: event.clientY - bounds.top - RULER_HEIGHT,
    }
  }

  function selectLayer(nodeId: NodeId, additive: boolean) {
    const selection = editor.selection
    if (!additive) selection.select([nodeId])
    else if (selection.selectedIds.includes(nodeId)) {
      selection.select(selection.selectedIds.filter((id) => id !== nodeId))
    } else selection.select([...selection.selectedIds, nodeId])
  }

  function deleteKeyframes(ids: string[]) {
    if (ids.length === 0) return
    // a focused keyframe goes, and the editor's keys would go with it
    dock?.focus({ preventScroll: true })
    editor.document.execute(RemoveKeyframesCommand(ids))
    editor.timeline.clearKeyframes()
    contextMenu = null
  }

  function applyEasing(ids: string[], easing: Easing) {
    if (ids.length === 0) return
    editor.document.execute(SetKeyframeEasingCommand(ids, easing))
    contextMenu = null
    easingSubmenuOpen = false
  }

  /** The easing name on a segment opens the key's menu at its Easing list, as a right-click. */
  function openEasingMenu(event: MouseEvent & { currentTarget: HTMLElement }, keyframeId: string) {
    event.stopPropagation()
    if (!selectedKeyframeIds.includes(keyframeId)) editor.timeline.selectKeyframes([keyframeId])
    const bounds = event.currentTarget.getBoundingClientRect()
    contextMenu = { x: bounds.left, y: bounds.bottom, keyframeId }
    easingSubmenuOpen = true
  }

  function beginKeyframeDrag(
    event: PointerEvent & { currentTarget: HTMLButtonElement },
    keyframeId: string,
  ) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const currentSelection = editor.timeline.selectedKeyframeIds
    const nextSelection = event.shiftKey
      ? [...new Set([...currentSelection, keyframeId])]
      : currentSelection.includes(keyframeId)
        ? currentSelection
        : [keyframeId]
    editor.timeline.selectKeyframes(nextSelection)
    const timesById = new Map(
      project.tracks.flatMap((track) =>
        track.keyframes.map((keyframe) => [keyframe.id, keyframe.time] as const),
      ),
    )
    const selectedTimes = nextSelection.flatMap((id) => {
      const time = timesById.get(id)
      return time === undefined ? [] : [time]
    })
    if (selectedTimes.length === 0) return
    const ids = nextSelection.filter((id) => timesById.has(id))
    const selected = new Set(ids)
    keyframeDragSequence += 1
    drag = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      ids,
      selectedTimes,
      otherTimes: [...timesById.entries()].flatMap(([id, time]) =>
        selected.has(id) ? [] : [time],
      ),
      minTime: Math.min(...selectedTimes),
      maxTime: Math.max(...selectedTimes),
      lastDelta: 0,
      moved: false,
      collapseOnClick:
        !event.shiftKey && currentSelection.length > 1 && currentSelection.includes(keyframeId),
      clickedId: keyframeId,
      mergeKey: `timeline-keyframe-drag-${keyframeDragSequence}`,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveKeyframeDrag(event: PointerEvent) {
    const current = drag
    if (!current || current.pointerId !== event.pointerId) return
    const clientDelta = event.clientX - current.startClientX
    if (!current.moved && Math.abs(clientDelta) < 2) return
    current.moved = true
    let desiredDelta = (clientDelta / pixelsPerSecond) * 1000
    desiredDelta = Math.min(
      project.duration - current.maxTime,
      Math.max(-current.minTime, desiredDelta),
    )
    if (!event.altKey) {
      desiredDelta = snapKeyframeDelta(
        current.selectedTimes,
        desiredDelta,
        project.fps,
        current.otherTimes,
        (8 / pixelsPerSecond) * 1000,
      )
      desiredDelta = Math.min(
        project.duration - current.maxTime,
        Math.max(-current.minTime, desiredDelta),
      )
    }
    const incrementalDelta = desiredDelta - current.lastDelta
    if (Math.abs(incrementalDelta) < 1e-7) return
    const command = MoveKeyframesCommand(current.ids, incrementalDelta)
    command.mergeKey = current.mergeKey
    editor.document.execute(command)
    current.lastDelta = desiredDelta
  }

  function endKeyframeDrag(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    const current = drag
    if (current?.pointerId !== event.pointerId) return
    if (!current.moved && current.collapseOnClick) {
      editor.timeline.selectKeyframes([current.clickedId])
    }
    drag = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function finishMarquee(state: MarqueeState) {
    const box = normalizedBox(state)
    const matches: string[] = []
    rows.forEach((row, rowIndex) => {
      if (row.kind !== 'track' && row.kind !== 'boneTrack') return
      for (const keyframe of row.track.keyframes) {
        const keyframeBox = {
          x: timeX(keyframe.time) - 6,
          y: rowIndex * rowHeight + rowHeight / 2 - 6,
          width: 12,
          height: 12,
        }
        if (intersects(box, keyframeBox)) matches.push(keyframe.id)
      }
    })
    editor.timeline.selectKeyframes(matches, state.additive)
  }

  function handleTimelineKeyDown(event: KeyboardEvent) {
    if (isEditableTarget(event.target)) return
    const modifier = event.ctrlKey || event.metaKey
    if (modifier && letterKey(event) === 'c') {
      event.preventDefault()
      event.stopPropagation()
      clipboard = selectedKeyframeIds.flatMap((id) => {
        const match = findKeyframe(project, id)
        return match
          ? [
              {
                nodeId: match.track.nodeId,
                ...(match.track.boneId !== undefined ? { boneId: match.track.boneId } : {}),
                property: match.track.property,
                time: match.keyframe.time,
                value: match.keyframe.value,
                easing: match.keyframe.easing,
              },
            ]
          : []
      })
      return
    }
    if (modifier && letterKey(event) === 'v') {
      event.preventDefault()
      event.stopPropagation()
      if (clipboard.length === 0) return
      const command = PasteKeyframesCommand(clipboard, currentTime)
      editor.document.execute(command)
      editor.timeline.selectKeyframes(command.pastedIds)
      clipboard.forEach((item) =>
        item.boneId !== undefined
          ? editor.timeline.revealBone(item.boneId)
          : editor.timeline.revealNode(item.nodeId),
      )
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selectedKeyframeIds.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      deleteKeyframes(selectedKeyframeIds)
      return
    }
    if (event.key === 'Escape') {
      editor.timeline.clearKeyframes()
      contextMenu = null
      easingEditor = null
    }
  }

  function handleWheel(event: WheelEvent) {
    if (!scroll) return
    const element = scroll
    // ⌘ or Ctrl, as the list says (⌘-wheel on a Mac; a trackpad pinch arrives with Ctrl)
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      const pointerX = Math.max(0, event.clientX - bounds.left - labelWidth)
      const timeAtPointer = ((element.scrollLeft + pointerX - TIME_ORIGIN) / pixelsPerSecond) * 1000
      const next = Math.min(
        MAX_PIXELS_PER_SECOND,
        Math.max(MIN_PIXELS_PER_SECOND, pixelsPerSecond * Math.exp(-event.deltaY * 0.002)),
      )
      pixelsPerSecond = next
      requestAnimationFrame(() => {
        element.scrollLeft = Math.max(0, TIME_ORIGIN + (timeAtPointer * next) / 1000 - pointerX)
      })
      return
    }
    if (event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault()
      element.scrollLeft += event.deltaY
    }
  }
</script>

{#snippet summaryCell(summaryTimes: number[], selected: boolean, showEmpty: boolean)}
  <div class={['timeline-time-cell', 'is-layer-time', selected && 'is-selected']}>
    {#if summaryTimes.length > 1}
      <span
        class="timeline-summary-segment"
        style:left="{timeX(summaryTimes[0])}px"
        style:width="{((summaryTimes.at(-1)! - summaryTimes[0]) * pixelsPerSecond) / 1000}px"
      ></span>
    {/if}
    {#each summaryTimes as time (time)}
      <span class="timeline-summary-keyframe" style:left="{timeX(time)}px"></span>
    {/each}
    {#if showEmpty}
      <span class="timeline-empty-track">{t('timeline.noKeyframes')}</span>
    {/if}
  </div>
{/snippet}

{#snippet trackCell(track: AnimTrack, selected: boolean, propertyName: string)}
  {@const sortedKeyframes = [...track.keyframes].sort((a, b) => a.time - b.time)}
  <div class={['timeline-time-cell', selected && 'is-selected']}>
    {#each sortedKeyframes.slice(0, -1) as keyframe, index (`segment-${keyframe.id}`)}
      <span
        class={['timeline-keyframe-segment', keyframe.easing.kind === 'hold' && 'is-hold']}
        style:left="{timeX(keyframe.time)}px"
        style:width="{((sortedKeyframes[index + 1].time - keyframe.time) * pixelsPerSecond) /
          1000}px"
        ><button
          class="timeline-easing-label"
          type="button"
          title={t('timeline.chooseEasing')}
          onpointerdown={(event) => event.stopPropagation()}
          onclick={(event) => openEasingMenu(event, keyframe.id)}
          >{easingLabel(keyframe.easing)}</button
        ></span
      >
    {/each}
    {#each track.keyframes as keyframe (keyframe.id)}
      {@const keyframeSelected = selectedKeyframeIds.includes(keyframe.id)}
      <button
        class={[
          'timeline-keyframe',
          (keyframeSelected || Math.abs(keyframe.time - currentTime) < 0.001) && 'is-selected',
          keyframe.easing.kind === 'hold' && 'is-hold',
        ]}
        data-keyframe-id={keyframe.id}
        type="button"
        aria-label={t('timeline.keyframeAria', {
          property: propertyName,
          time: Math.round(keyframe.time),
        })}
        aria-pressed={keyframeSelected}
        title={t('timeline.keyframeTitle', {
          property: propertyName,
          time: Math.round(keyframe.time),
        })}
        style:left="{timeX(keyframe.time)}px"
        onpointerdown={(event) => beginKeyframeDrag(event, keyframe.id)}
        onpointermove={moveKeyframeDrag}
        onpointerup={endKeyframeDrag}
        onpointercancel={endKeyframeDrag}
        oncontextmenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (!selectedKeyframeIds.includes(keyframe.id)) {
            editor.timeline.selectKeyframes([keyframe.id])
          }
          contextMenu = { x: event.clientX, y: event.clientY, keyframeId: keyframe.id }
          easingSubmenuOpen = false
        }}
      ></button>
    {/each}
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  bind:this={dock}
  class={['timeline-dock', pointerFocused && 'is-pointer-focused']}
  style:height="{dockHeight}px"
  aria-label={t('timeline.label')}
  tabindex="0"
  onkeydown={(event) => {
    pointerFocused = false
    handleTimelineKeyDown(event)
  }}
  onfocusout={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) pointerFocused = false
  }}
  onpointerdowncapture={(event) => {
    if (!isEditableTarget(event.target)) {
      pointerFocused = true
      event.currentTarget.focus({ preventScroll: true })
    }
  }}
>
  <div
    class="timeline-resize"
    role="separator"
    aria-orientation="horizontal"
    aria-label={t('timeline.resize')}
    aria-valuemin={TIMELINE_MIN_HEIGHT}
    aria-valuemax={maxDockHeight}
    aria-valuenow={dockHeight}
    tabindex="0"
    onpointerdown={(event) => {
      if (event.button !== 0) return
      event.preventDefault()
      resize = { pointerId: event.pointerId, startY: event.clientY, startHeight: dockHeight }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onpointermove={(event) => {
      if (!resize || resize.pointerId !== event.pointerId) return
      resizeTo(resize.startHeight + resize.startY - event.clientY)
    }}
    onpointerup={(event) => {
      if (!resize || resize.pointerId !== event.pointerId) return
      resize = null
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId)
    }}
    onpointercancel={() => {
      resize = null
    }}
    onkeydown={(event) => {
      const step =
        event.key === 'ArrowUp' ? RESIZE_STEP : event.key === 'ArrowDown' ? -RESIZE_STEP : 0
      if (!step) return
      event.preventDefault()
      event.stopPropagation()
      resizeTo(dockHeight + step)
    }}
  ></div>
  <TransportBar />
  {#if CurveEditor}
    <CurveEditor />
  {/if}
  <div
    class="timeline-scroll"
    style:display={CurveEditor ? 'none' : null}
    bind:this={scroll}
    onscroll={(event) => {
      scrollLeft = event.currentTarget.scrollLeft
    }}
    onwheel={handleWheel}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="timeline-content"
      bind:this={content}
      style:width="{labelWidth + timeWidth}px"
      style:min-height="{Math.max(contentHeight, 1)}px"
      style:--svg-timeline-minor-px="{minorTickPixels}px"
      style:--svg-timeline-origin="{TIME_ORIGIN}px"
      onpointerdown={(event) => {
        if (event.button !== 0) return
        const target = event.target instanceof Element ? event.target : null
        if (!target?.closest('.timeline-time-cell') || target.closest('[data-keyframe-id]')) return
        const point = pointInRows(event)
        if (!event.shiftKey) editor.timeline.clearKeyframes()
        marquee = {
          pointerId: event.pointerId,
          start: point,
          current: point,
          additive: event.shiftKey,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onpointermove={(event) => {
        if (!marquee || marquee.pointerId !== event.pointerId) return
        marquee = { ...marquee, current: pointInRows(event) }
      }}
      onpointerup={(event) => {
        if (!marquee || marquee.pointerId !== event.pointerId) return
        finishMarquee({ ...marquee, current: pointInRows(event) })
        marquee = null
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      }}
      onpointercancel={() => {
        marquee = null
      }}
    >
      <div class="timeline-header">
        <div class="timeline-corner">
          <span>{t('timeline.layers')}</span>
        </div>
        <TimeRuler
          duration={project.duration}
          {pixelsPerSecond}
          {scrollLeft}
          viewportWidth={timeViewportWidth}
          originOffset={TIME_ORIGIN}
        />
      </div>

      <div class="timeline-rows">
        {#each rows as row (rowKey(row))}
          {#if row.kind === 'layer'}
            {@const selected = selectedNodeIds.includes(row.node.id)}
            {@const trackCount = project.tracks.filter(
              (track) => track.nodeId === row.node.id,
            ).length}
            {@const summaryTimes = animationTimes(project, row.node)}
            {@const expanded = expandedNodeIds.includes(row.node.id)}
            <div class="timeline-row is-layer">
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class={['timeline-row-label', selected && 'is-selected']}
                style:--svg-timeline-depth={row.depth}
                onclick={(event) => selectLayer(row.node.id, event.shiftKey)}
              >
                {#if trackCount > 0}
                  <button
                    class="timeline-disclosure"
                    type="button"
                    aria-label={t(expanded ? 'timeline.collapseTracks' : 'timeline.expandTracks', {
                      name: row.node.name,
                    })}
                    title={t(expanded ? 'timeline.collapseTracks' : 'timeline.expandTracks', {
                      name: row.node.name,
                    })}
                    onclick={(event) => {
                      event.stopPropagation()
                      editor.timeline.toggleNode(row.node.id)
                    }}><Icon name={expanded ? 'chevronDown' : 'chevronRight'} /></button
                  >
                {:else}
                  <span class="timeline-disclosure"></span>
                {/if}
                <span class="timeline-layer-icon" aria-hidden="true"
                  ><Icon name={NODE_ICONS[row.node.type]} /></span
                >
                <span class="timeline-layer-name">{row.node.name}</span>
                {#if summaryTimes.length > 0}
                  <span
                    class="timeline-track-count"
                    title={t('timeline.keyframeCount', { count: summaryTimes.length })}
                    ><span class="timeline-track-summary-diamond" aria-hidden="true"></span></span
                  >
                {/if}
              </div>
              {@render summaryCell(summaryTimes, selected, firstUnkeyedRow === rowKey(row))}
            </div>
          {:else if row.kind === 'track'}
            {@const selected = selectedNodeIds.includes(row.node.id)}
            {@const propertyName = propertyLabel(row.track.property)}
            <div class="timeline-row is-property">
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class={['timeline-row-label', selected && 'is-selected']}
                style:--svg-timeline-depth={row.depth}
                onclick={(event) => selectLayer(row.node.id, event.shiftKey)}
              >
                <span class="timeline-property-diamond" aria-hidden="true"></span>
                <span class="timeline-property-name">{propertyName}</span>
              </div>
              {@render trackCell(row.track, selected, propertyName)}
            </div>
          {:else if row.kind === 'bone'}
            {@const selected = selectedBoneId === row.bone.id}
            {@const summaryTimes = boneTimes(row.bone.id)}
            {@const expanded = expandedBoneIds.includes(row.bone.id)}
            <div class="timeline-row is-layer">
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class={['timeline-row-label', 'timeline-bone-label', selected && 'is-selected']}
                style:--svg-timeline-depth={row.depth}
                onclick={() => editor.selection.selectBone(row.bone.id)}
              >
                {#if summaryTimes.length > 0}
                  <button
                    class="timeline-disclosure"
                    type="button"
                    aria-label={t(expanded ? 'timeline.collapseTracks' : 'timeline.expandTracks', {
                      name: row.bone.name,
                    })}
                    title={t(expanded ? 'timeline.collapseTracks' : 'timeline.expandTracks', {
                      name: row.bone.name,
                    })}
                    onclick={(event) => {
                      event.stopPropagation()
                      editor.timeline.toggleBone(row.bone.id)
                    }}><Icon name={expanded ? 'chevronDown' : 'chevronRight'} /></button
                  >
                {:else}
                  <span class="timeline-disclosure"></span>
                {/if}
                <span class="timeline-layer-icon" aria-hidden="true"><Icon name="bone" /></span>
                <span class="timeline-layer-name">{row.bone.name}</span>
                {#if summaryTimes.length > 0}
                  <span
                    class="timeline-track-count"
                    title={t('timeline.keyframeCount', { count: summaryTimes.length })}
                    ><span class="timeline-track-summary-diamond" aria-hidden="true"></span></span
                  >
                {/if}
              </div>
              {@render summaryCell(summaryTimes, selected, firstUnkeyedRow === rowKey(row))}
            </div>
          {:else}
            {@const selected = selectedBoneId === row.bone.id}
            {@const propertyName = propertyLabel(row.track.property)}
            {@const solved = row.track.property === 'rotation' && ikDriven.has(row.bone.id)}
            <div class={['timeline-row', 'is-property', solved && 'is-ik-driven']}>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class={['timeline-row-label', 'timeline-bone-label', selected && 'is-selected']}
                style:--svg-timeline-depth={row.depth}
                title={solved ? t('bones.ikDrivenTrack') : undefined}
                onclick={() => editor.selection.selectBone(row.bone.id)}
              >
                <span class="timeline-property-diamond" aria-hidden="true"></span>
                <span class="timeline-property-name">{propertyName}</span>
              </div>
              {@render trackCell(row.track, selected, propertyName)}
            </div>
          {/if}
        {/each}
      </div>

      {#if project.tracks.length === 0}
        <div class="timeline-empty-state">{t('timeline.emptyHint')}</div>
      {/if}

      <div
        class="timeline-playhead"
        style:left="{labelWidth + timeX(currentTime)}px"
        aria-hidden="true"
      ></div>
      {#if marqueeBox}
        <div
          class="timeline-marquee"
          style:left="{labelWidth + marqueeBox.x}px"
          style:top="{RULER_HEIGHT + marqueeBox.y}px"
          style:width="{marqueeBox.width}px"
          style:height="{marqueeBox.height}px"
          aria-hidden="true"
        ></div>
      {/if}
    </div>
  </div>

  {#if contextMenu}
    {@const menu = contextMenu}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="timeline-context-menu"
      bind:this={contextMenuElement}
      role="menu"
      {@attach menuAt({ x: menu.x, y: menu.y })}
      oncontextmenu={(event) => event.preventDefault()}
    >
      <button
        class="is-danger"
        type="button"
        role="menuitem"
        onclick={() => deleteKeyframes(contextTargets)}>{t('menu.edit.delete')}</button
      >
      <div role="separator"></div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="timeline-submenu-wrap"
        onpointerenter={() => {
          easingSubmenuOpen = true
        }}
      >
        <button
          bind:this={easingTrigger}
          type="button"
          role="menuitem"
          aria-label={t('timeline.chooseEasing')}
          title={t('timeline.chooseEasing')}
          onclick={() => {
            easingSubmenuOpen = true
          }}><span>{t('timeline.easing')}</span><Icon name="chevronRight" /></button
        >
        {#if easingSubmenuOpen}
          <div
            class="timeline-easing-submenu"
            role="menu"
            aria-label={t('timeline.easingPresets')}
            {@attach submenuOf(easingTrigger)}
          >
            <button
              type="button"
              role="menuitem"
              onclick={() => applyEasing(contextTargets, { kind: 'linear' })}
              >{t('easing.linear')}</button
            >
            <button
              type="button"
              role="menuitem"
              onclick={() => applyEasing(contextTargets, { kind: 'hold' })}
              >{t('easing.hold')}</button
            >
            <div role="separator"></div>
            {#each PRESET_NAMES as name (name)}
              <button
                type="button"
                role="menuitem"
                onclick={() => applyEasing(contextTargets, { kind: 'preset', name })}
                >{presetLabel(name)}</button
              >
            {/each}
            <div role="separator"></div>
            <button
              type="button"
              role="menuitem"
              onclick={() => {
                easingEditor = { ids: contextTargets, x: menu.x + 8, y: Math.max(48, menu.y - 170) }
                contextMenu = null
              }}>{t('timeline.customEasing')}</button
            >
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if easingEditor}
    <!-- loaded on first use -->
    {#await import('../EasingEditor/EasingEditor.svelte') then { default: EasingEditor }}
      <EasingEditor
        keyframeIds={easingEditor.ids}
        position={{ x: easingEditor.x, y: easingEditor.y }}
        onClose={() => {
          easingEditor = null
        }}
      />
    {/await}
  {/if}
</section>
