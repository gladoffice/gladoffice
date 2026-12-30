<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { CirclePause } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { SEGMENT_MIN, pausesOf, withPause, withoutPause } from '../../animation/slide-timeline'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { timeline } from './state.svelte'

  /** adds a pause point at the playhead, or removes the one there (one tool of the transport bar) */
  const own = $derived(editor.page.timeline)
  const here = $derived(
    own ? pausesOf(own).findIndex((p) => Math.abs(p - timeline.playhead) < SEGMENT_MIN) + 1 : 0,
  )
  const room = $derived(
    !!own && timeline.playhead >= SEGMENT_MIN && own.length - timeline.playhead >= SEGMENT_MIN,
  )
  const name = $derived(here ? t('Remove the pause point') : t('Add a pause point'))
  const toggle = () =>
    editor.mapDocument((d) => {
      const page = d.pages[editor.pageIndex]!
      if (!page.timeline) return
      page.timeline = here
        ? withoutPause(page.timeline, here)
        : withPause(page.timeline, timeline.playhead)
    })
</script>

<button
  type="button"
  class="pause"
  class:here
  title={name}
  aria-label={name}
  disabled={!here && !room}
  data-pause-toggle
  data-command="timeline.pause-point"
  onclick={toggle}
>
  <Icon icon={CirclePause} size={15} />
</button>

<style>
  .pause {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-500);
  }

  .here {
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .pause:hover {
      color: var(--color-ink-800);
      background-color: var(--color-ink-50);
    }
  }
</style>
