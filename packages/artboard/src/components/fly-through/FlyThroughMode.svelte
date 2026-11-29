<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Play } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    setFlyThrough,
    setFlyThroughSlides,
    setFlyThroughStop,
    flyThroughOf,
  } from '../../fly-through/edit'
  import { slidesOf, type FlyThroughSlides } from '../../fly-through/slides'
  import { resolveKind } from '../../export/html/kind'
  import { SITE_STOPS_NOTE, FLY_THROUGH_KIND_NAMES } from '../../fly-through/names'
  import { flyThroughTrack } from '../../fly-through/track'
  import type { FlyThrough, FlyThroughKind } from '../../types-fly-through'
  import { ui } from '../uiState.svelte'
  import { flyThroughPanels } from './kind-panels'
  import BackgroundLayers from './layers/Panel.svelte'
  import { currentStop, flyThroughFrame, flyThroughTarget, flyThroughView } from './state.svelte'
  import FlyThroughStill from './FlyThroughStill.svelte'
  import { createShape } from '../../utils/factory'

  /**
   * Fly-through mode's side panel (docs/spec/fly-through.md, 4.1 and 4.5): on a document without
   * a fly-through the kind chooser, with one the kind's own panel; Preview transition and Done.
   * Escape (or Done, or the status bar's toggle) goes back to Page mode.
   */
  let { narrow = false }: { narrow?: boolean } = $props()

  const KINDS: FlyThroughKind[] = ['strip', 'model', 'road', 'space', 'canvas', 'fixed']
  /** the fly-through a choice sets; the 3D object sets none until its model is picked (4.4) */
  const DEFAULTS: Record<FlyThroughKind, FlyThrough | null> = {
    strip: { kind: 'strip', theme: 'meadow' },
    model: null,
    road: { kind: 'road', theme: 'neon' },
    space: { kind: 'space', environment: { theme: 'night' } },
    canvas: { kind: 'canvas' },
    fixed: { kind: 'fixed' },
  }
  /** what each kind's preview still draws */
  const SAMPLES: Record<FlyThroughKind, FlyThrough> = {
    strip: DEFAULTS.strip!,
    model: { kind: 'model', src: '', bounds: { center: [0, 0, 0], radius: 1 } },
    road: DEFAULTS.road!,
    space: DEFAULTS.space!,
    canvas: DEFAULTS.canvas!,
    // a scene of two discs, the one passing over the other
    fixed: {
      kind: 'fixed',
      backdrop: '#1c2541',
      objects: [
        {
          element: createShape({
            id: 'a',
            shapeId: 'circle',
            x: 760,
            y: 340,
            width: 400,
            height: 400,
            fill: '#ffd166',
          }),
        },
        {
          element: createShape({
            id: 'b',
            shapeId: 'circle',
            x: 900,
            y: 300,
            width: 400,
            height: 400,
            fill: '#0b1020',
          }),
        },
      ],
    },
  }
  /** a canvas's preview is in flight, so it shows two boards on the plane */
  const SAMPLE_T: Partial<Record<FlyThroughKind, number>> = { canvas: 0.5 }

  const target = $derived(flyThroughTarget(editor.doc, editor.page.id))
  const site = $derived(target.page !== undefined)
  const flyThrough = $derived(flyThroughOf(editor.doc, target))
  const at = $derived(currentStop(editor.doc, editor.page.id))
  const kind = $derived(flyThrough?.kind ?? flyThroughView.pending)
  const video = $derived(resolveKind(editor.doc) === 'video')
  const slides = $derived(slidesOf(flyThrough))
  const frame = $derived(flyThroughFrame(editor.doc))
  const thumb = $derived({ width: 160, height: Math.round((160 * frame.height) / frame.width) })

  function choose(choice: FlyThroughKind) {
    const next = DEFAULTS[choice]
    flyThroughView.pending = next ? null : choice
    // a platformer's theme brings its pieces, layers and hero from the library (3.1)
    if (choice === 'strip') {
      const at = target
      void import('./strip/actions').then((m) => m.newStrip(at, 'meadow'))
    } else if (next) editor.mapDocument((d) => setFlyThrough(d, next, target))
  }

  const done = () => (ui.flyThrough = false)

  function preview() {
    flyThroughView.previewing?.abort()
    flyThroughView.previewing = new AbortController()
  }

  // Escape: stops a playing preview, else back to Page mode (a field or a popover keeps its own)
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || ui.dialog || ui.presenting) return
      const el = e.target as HTMLElement | null
      if (el?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (flyThroughView.previewing) {
        flyThroughView.previewing.abort()
        flyThroughView.previewing = null
      } else done()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // leaving Fly-through mode forgets the chooser's pending kind and stops a preview
  $effect(() => () => flyThroughView.reset())
</script>

<aside
  class="fly-through-mode"
  class:narrow
  data-fly-through-mode
  aria-label={t('Fly-through mode')}
>
  <header class="head">
    <h2>{kind ? t(FLY_THROUGH_KIND_NAMES[kind]) : t('Choose a fly-through')}</h2>
    {#if flyThrough}
      <label class="slides">
        {site ? t('Sections') : video ? t('Scenes|fly-through placement') : t('Slides')}
        <select
          data-fly-through-slides
          value={slides}
          onchange={(event) => {
            const mode = event.currentTarget.value as FlyThroughSlides
            editor.mapDocument((doc) => setFlyThroughSlides(doc, mode, target))
          }}
        >
          <option value="scene">{t('In the scene')}</option>
          {#if flyThrough.kind !== 'canvas'}
            <option value="canvas">{t('On a 2D canvas')}</option>
          {/if}
          <option value="flat">{t('Normal transitions')}</option>
        </select>
      </label>
    {/if}
    {#if site}<p class="note">{t(SITE_STOPS_NOTE)}</p>{/if}
  </header>

  <div class="body">
    {#if !kind}
      <div class="kinds">
        {#each KINDS as choice (choice)}
          {@const sample = SAMPLES[choice]}
          <button
            type="button"
            class="kind"
            data-fly-through-kind={choice}
            onclick={() => choose(choice)}
          >
            <span class="kind-still" style:aspect-ratio="{thumb.width} / {thumb.height}">
              <FlyThroughStill
                flyThrough={sample}
                track={flyThroughTrack(sample, at.stops, frame)}
                t={SAMPLE_T[choice] ?? 0}
                width={thumb.width}
                height={thumb.height}
              />
            </span>
            <span class="kind-name">{t(FLY_THROUGH_KIND_NAMES[choice])}</span>
          </button>
        {/each}
        <button type="button" class="kind none" data-fly-through-kind="none" onclick={done}>
          <span class="kind-name">{t('None|fly-through kind')}</span>
        </button>
      </div>
    {:else}
      {#if slides === 'canvas'}
        {#await flyThroughPanels.canvas() then panel}
          <panel.default {target} stop={at.stops[at.index]?.id} />
        {/await}
      {/if}
      {#await flyThroughPanels[kind]() then panel}
        <panel.default {target} stop={at.stops[at.index]?.id} />
      {/await}
      {@const here = at.stops[at.index]?.id}
      {#if flyThrough && here}
        <!-- every kind's stop: zoom reveal (docs/spec/fly-through.md, 11.3) -->
        <label class="reveal" title={t("Hide this stop's content until the camera comes near")}>
          <input
            type="checkbox"
            data-fly-through-reveal={here}
            checked={flyThrough.stops?.[here]?.reveal === true}
            onchange={(e) => {
              const on = e.currentTarget.checked
              editor.mapDocument((d) =>
                setFlyThroughStop(d, here, { reveal: on ? true : null }, target),
              )
            }}
          />
          {t('Zoom reveal')}
        </label>
      {/if}
      {#if flyThrough}
        {#key target.page}<BackgroundLayers {target} />{/key}
      {/if}
    {/if}
  </div>

  <footer class="foot">
    <button
      type="button"
      class="btn"
      data-command="fly-through.preview"
      data-fly-through-preview-button
      disabled={!flyThrough || at.index >= at.stops.length - 1 || !!flyThroughView.previewing}
      onclick={preview}
    >
      <Icon icon={Play} size={14} />
      {t('Preview transition')}
    </button>
    <button type="button" class="btn primary" data-command="fly-through.done" onclick={done}>
      {t('Done')}
    </button>
  </footer>
</aside>

<style>
  .fly-through-mode {
    display: flex;
    width: 16rem;
    flex-shrink: 0;
    flex-direction: column;
    border-left: 1px solid var(--color-ink-100);
    background-color: var(--color-surface);
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }

  .fly-through-mode.narrow {
    width: auto;
    max-height: 40%;
    border-left: none;
    border-top: 1px solid var(--color-ink-100);
  }

  .head {
    padding: 0.75rem 0.75rem 0.25rem;
  }

  h2 {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-ink-900);
  }

  .slides {
    display: grid;
    gap: 0.25rem;
    margin-top: 0.5rem;
  }

  .slides select {
    width: 100%;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
    padding: 0.25rem;
    cursor: pointer;
  }

  .note {
    margin: 0.25rem 0 0;
    color: var(--color-ink-500);
  }

  .body {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 0.5rem 0.75rem;
  }

  .reveal {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin-top: 0.5rem;
    cursor: pointer;
  }

  .kinds {
    display: grid;
    gap: 0.5rem;
  }

  .kind {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.5rem;
    background-color: var(--color-surface);
    padding: 0.375rem;
    text-align: left;
    cursor: pointer;
    color: var(--color-ink-800);
  }

  .kind:hover {
    border-color: var(--color-brand-400);
  }

  .kind-still {
    display: block;
    width: 100%;
    overflow: hidden;
    border-radius: 0.25rem;
  }

  .kind-name {
    font-weight: 500;
  }

  .kind.none {
    align-items: center;
    padding-block: 0.5rem;
  }

  .foot {
    display: flex;
    gap: 0.5rem;
    border-top: 1px solid var(--color-ink-100);
    padding: 0.5rem 0.75rem;
  }

  .btn {
    display: flex;
    height: 2rem;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background-color: var(--color-surface);
    font-weight: 500;
    color: var(--color-ink-800);
    cursor: pointer;
  }

  .btn:hover:not(:disabled) {
    background-color: var(--color-ink-100);
  }

  .btn.primary {
    flex: 0 0 auto;
    padding-inline: 0.875rem;
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .btn.primary:hover {
    background-color: var(--color-brand-700);
  }
</style>
