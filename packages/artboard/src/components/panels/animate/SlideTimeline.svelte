<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { toClicks, toTimeline } from '../../../animation/slide-clicks'
  import { editor } from '../../../store/editorStore.svelte'
  import { t } from '../../../i18n'

  /** a slide on a clock (docs/spec/editors/design-animation.md, Animated presentations) */
  const toggle = (on: boolean) =>
    editor.mapDocument((d) => (on ? toTimeline : toClicks)(d.pages[editor.pageIndex]!))
</script>

<label class="timeline-toggle">
  <input
    type="checkbox"
    checked={!!editor.page.timeline}
    onchange={(e) => toggle(e.currentTarget.checked)}
    aria-describedby="slide-timeline-hint"
    data-command="panel.animate.timeline"
    data-slide-timeline
  />
  <span>{t('Timeline')}</span>
</label>
<p id="slide-timeline-hint" class="timeline-hint">
  {t('The slide plays on a clock and waits for a click at each pause point.')}
</p>

<style>
  .timeline-toggle {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .timeline-toggle input {
    accent-color: var(--color-brand-600);
  }

  .timeline-hint {
    margin-top: 0.25rem;
    color: var(--color-ink-400);
  }
</style>
