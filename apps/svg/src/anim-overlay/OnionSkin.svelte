<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  /**
   * The onion skin (svg-bones.md, Onion skin and motion paths): the document at the frames
   * before and after the playhead, as flat silhouettes in the before and after token colours,
   * fading with distance. The canvas draws it under the artwork; it takes no pointer events
   * and is never part of the document or an export. Hidden while the animation plays.
   */
  import { onDestroy, untrack } from 'svelte'
  import { createRenderIdScope } from '../io/render-ids'
  import { getEditor } from '../store/editor.svelte'
  import OnionGhost from './OnionGhost.svelte'
  import { advanceOverlaySamples, ghostProjectAt, releaseOverlaySamples } from './sampling'
  import { ghostOpacity, onionTimes, type GhostSide } from './times'

  let { width, height }: { width: number; height: number } = $props()

  // turned off: its samples go too (motion paths, if on, sample again)
  onDestroy(releaseOverlaySamples)

  const editor = getEditor()
  const uid = $props.id()
  const filterId = (side: GhostSide) => `${uid}-onion-${side}`
  // one id scope per ghost slot, so two ghosts never share a gradient or clip id
  const scopes = new Map<string, ReturnType<typeof createRenderIdScope>>()
  const scopeFor = (slot: string) => {
    let scope = scopes.get(slot)
    if (!scope) scopes.set(slot, (scope = createRenderIdScope(`${uid}-onion-${slot}-`)))
    return scope
  }

  // While the playhead moves, the ghosts wait: they follow it once it has rested for two frames,
  // so a scrub never waits for four more copies of the drawing (svg-bones.md, Cost). While
  // playing they are hidden and keep the time, and a stop (a pause, or the end, which seeks
  // and pauses at once) shows the stopped frame's ghosts at once.
  let ghostTime = $state(untrack(() => editor.playback.currentTime))
  let wasPlaying = untrack(() => editor.playback.playing)
  $effect(() => {
    const time = editor.playback.currentTime
    const playing = editor.playback.playing
    const stopped = wasPlaying && !playing
    wasPlaying = playing
    if (playing || stopped) {
      ghostTime = time
      return
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (ghostTime = time))
    })
    return () => cancelAnimationFrame(frame)
  })

  const ghosts = $derived.by(() => {
    const project = editor.document.project
    // an edit drops the older version's samples, even while no ghost is drawn
    advanceOverlaySamples(project)
    if (editor.playback.playing) return []
    const settings = editor.view.onion
    // the farthest first, so the nearer ghosts lie over them
    return onionTimes(ghostTime, settings, project)
      .sort((a, b) => b.index - a.index)
      .map((ghost) => {
        const slot = `${ghost.side}-${ghost.index}`
        const scope = scopeFor(slot)
        return {
          slot,
          time: ghost.time,
          side: ghost.side,
          prefix: scope.prefix,
          opacity: ghostOpacity(
            ghost.index,
            ghost.side === 'before' ? settings.before : settings.after,
          ),
          project: scope.project(ghostProjectAt(project, ghost.time)),
        }
      })
  })
</script>

<g class="onion-skin" pointer-events="none" aria-hidden="true">
  <defs>
    {#each ['before', 'after'] as const as side (side)}
      <!-- the artboard as the region: a shape's stroke never clips at its box -->
      <filter
        id={filterId(side)}
        filterUnits="userSpaceOnUse"
        x="0"
        y="0"
        {width}
        {height}
        color-interpolation-filters="sRGB"
      >
        <feFlood class="onion-flood-{side}" />
        <feComposite in2="SourceAlpha" operator="in" />
      </filter>
    {/each}
  </defs>
  {#each ghosts as ghost (ghost.slot)}
    <OnionGhost
      project={ghost.project}
      prefix={ghost.prefix}
      time={ghost.time}
      side={ghost.side}
      opacity={ghost.opacity}
      filter={filterId(ghost.side)}
    />
  {/each}
</g>

<style>
  /* the colours are the editor's theme tokens (styles/theme.css), so each theme has its own */
  .onion-flood-before {
    flood-color: var(--svg-onion-before);
  }

  .onion-flood-after {
    flood-color: var(--svg-onion-after);
  }
</style>
