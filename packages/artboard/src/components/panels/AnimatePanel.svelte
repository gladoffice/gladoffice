<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ArrowDown, ArrowUp, Play, Sparkles, Trash2 } from 'lucide'
  import { ANIMATION_CSS, ANIMATION_EFFECTS } from '../../animation/keyframes'
  import { autoAnimate } from '../../animation/auto'
  import { oabPlayer } from '../../animation/player'
  import { buildTimeline, type Timeline } from '../../animation/timeline'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { AnimationEffect, CanvasElement, ElementAnimation, Page } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /** Entrance animations for the selection, or the page's animation list, transition and auto-animate. */
  const EFFECT_LABEL: Record<AnimationEffect, string> = {
    fade: 'Fade',
    'fly-up': 'Fly up',
    'fly-down': 'Fly down',
    'fly-left': 'Fly in from left',
    'fly-right': 'Fly in from right',
    zoom: 'Zoom',
    wipe: 'Wipe',
    typewriter: 'Typewriter',
    play: 'Play',
    pause: 'Pause',
    stop: 'Stop',
  }

  const DEFAULT_DURATION: Record<AnimationEffect, number> = {
    fade: 500,
    'fly-up': 600,
    'fly-down': 600,
    'fly-left': 600,
    'fly-right': 600,
    zoom: 700,
    wipe: 700,
    typewriter: 1200,
    play: 0,
    pause: 0,
    stop: 0,
  }

  /** play a timeline on the canvas (the editor's own page view), then settle */
  function previewOnCanvas(timeline: Timeline) {
    const root = document.querySelector<HTMLElement>('.oab-viewport')
    if (!root) return
    if (!document.getElementById('oab-anim-css')) {
      const style = document.createElement('style')
      style.id = 'oab-anim-css'
      style.textContent = ANIMATION_CSS
      document.head.appendChild(style)
    }
    const player = oabPlayer(root, timeline)
    player.reset()
    void player.playAuto().then(() => {
      const step = () => {
        if (player.next()) setTimeout(step, 900)
        else setTimeout(() => player.finish(), 900)
      }
      step()
    })
  }

  const preview = (ids: string[], effect: AnimationEffect, duration: number) =>
    previewOnCanvas({ auto: ids.map((id) => ({ id, effect, duration, delay: 0 })), clicks: [] })

  function label(el: CanvasElement): string {
    if (el.type === 'text') return el.text.replace(/\s+/g, ' ').slice(0, 28) || t('Text')
    if (el.type === 'image') return t('Image')
    if (el.type === 'group') return t('Group')
    if (el.type === 'line') return t('Line')
    return t('Shape')
  }

  const ids = $derived(editor.selection)
  // a video or audio clip can also be played by the show
  const effects = $derived<AnimationEffect[]>(
    ids.length && ids.every((id) => findElement(editor.page, id)?.type === 'media')
      ? [...ANIMATION_EFFECTS, 'play', 'pause', 'stop']
      : ANIMATION_EFFECTS,
  )
  const page = $derived(editor.page)

  // ── selection: its entrance
  const anim = $derived(ids.length ? findElement(page, ids[0])?.animation : undefined)

  const setEffect = (effect: AnimationEffect) => {
    const order =
      anim?.order ?? Math.max(-1, ...page.elements.map((e) => e.animation?.order ?? -1)) + 1
    editor.updateElements(ids, (el) => {
      el.animation = {
        effect,
        duration: anim && anim.effect === effect ? anim.duration : DEFAULT_DURATION[effect],
        delay: el.animation?.delay ?? 0,
        trigger: el.animation?.trigger ?? 'auto',
        order: el.animation?.order ?? order,
      }
    })
    preview(ids, effect, DEFAULT_DURATION[effect])
  }
  const patch = (p: Partial<ElementAnimation>) =>
    editor.updateElements(ids, (el) => {
      if (el.animation) el.animation = { ...el.animation, ...p }
    })

  // ── page: its animation list and transition
  const timeline = $derived(buildTimeline(page))
  const steps = $derived([
    ...timeline.auto.map((s) => ({ ...s, click: false })),
    ...timeline.clicks.flat().map((s) => ({ ...s, click: true })),
  ])

  const editPage = (fn: (p: Page) => void) =>
    editor.mapDocument((d) => fn(d.pages[editor.pageIndex]))

  /** swap the play order of two steps (orders are renumbered so ties can't stick) */
  const move = (i: number, dir: -1 | 1) => {
    const ordered = steps.map((s) => s.id)
    const j = i + dir
    if (j < 0 || j >= ordered.length) return
    ;[ordered[i], ordered[j]] = [ordered[j], ordered[i]]
    editPage((p) => {
      ordered.forEach((id, order) => {
        const el = findElement(p, id)
        if (el?.animation) el.animation.order = order
      })
    })
  }

  const animateAll = (all: boolean) =>
    editor.mapDocument((d) => {
      d.pages = d.pages.map((p, i) =>
        all || i === editor.pageIndex
          ? autoAnimate(p, { width: d.width, height: pageHeight(d, p) })
          : p,
      )
    })

  const transition = $derived(page.transition)
  const setTransition = (effect: 'none' | 'fade' | 'push' | 'zoom' | 'wipe' | 'split') =>
    editPage((p) => {
      if (effect === 'none') delete p.transition
      else p.transition = { effect, duration: transition?.duration ?? 600 }
    })
</script>

{#if ids.length}
  <div class="space-y-4 px-3 pb-4 text-xs">
    <div class="grid grid-cols-2 gap-1.5">
      {#each effects as effect (effect)}
        <button
          type="button"
          aria-pressed={anim?.effect === effect}
          onclick={() => setEffect(effect)}
          class="rounded-lg border px-2 py-2 text-left font-medium transition-colors {anim?.effect ===
          effect
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'}"
        >
          {t(EFFECT_LABEL[effect])}
        </button>
      {/each}
    </div>

    {#if anim}
      <div class="space-y-2">
        <span class="block font-semibold text-ink-500">{t('Starts')}</span>
        <Segmented
          value={anim.trigger}
          onChange={(trigger) => patch({ trigger })}
          options={[
            { value: 'auto', label: t('With the page') },
            { value: 'click', label: t('On click') },
          ]}
        />
      </div>
      <div class="flex flex-wrap gap-2">
        {#if anim.effect !== 'play' && anim.effect !== 'pause' && anim.effect !== 'stop'}
          <NumberField
            width={40}
            label={t('Duration')}
            suffix="ms"
            min={100}
            max={5000}
            step={100}
            value={anim.duration}
            onCommit={(duration) => patch({ duration })}
          />
        {/if}
        <NumberField
          width={40}
          label={t('Delay')}
          suffix="ms"
          min={0}
          max={10000}
          step={100}
          value={anim.delay}
          onCommit={(delay) => patch({ delay })}
        />
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          onclick={() => preview(ids, anim.effect, anim.duration)}
          class="flex items-center gap-1.5 rounded-lg bg-ink-100 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-200"
        >
          <Icon icon={Play} size={13} />
          {t('Preview')}
        </button>
        <button
          type="button"
          onclick={() =>
            editor.updateElements(ids, (el) => {
              delete el.animation
            })}
          class="flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold text-ink-500 hover:bg-ink-50 hover:text-red-600"
        >
          <Icon icon={Trash2} size={13} />
          {t('Remove animation')}
        </button>
      </div>
    {:else}
      <p class="text-ink-400">{t('Pick an effect to animate the selection.')}</p>
    {/if}
  </div>
{:else}
  <div class="space-y-5 px-3 pb-4 text-xs">
    <div class="space-y-2">
      <button
        type="button"
        onclick={() => animateAll(false)}
        class="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 font-semibold text-white hover:bg-brand-600"
      >
        <Icon icon={Sparkles} size={14} />
        {t('Auto-animate this page')}
      </button>
      <button
        type="button"
        onclick={() => animateAll(true)}
        class="w-full rounded-lg bg-ink-100 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-200"
      >
        {t('Auto-animate all pages')}
      </button>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="font-semibold text-ink-500">{t('On this page')}</span>
        {#if steps.length > 0}
          <button
            type="button"
            onclick={() => previewOnCanvas(timeline)}
            class="flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-brand-600 hover:bg-brand-50"
          >
            <Icon icon={Play} size={12} />
            {t('Preview page')}
          </button>
        {/if}
      </div>
      {#if steps.length === 0}
        <p class="text-ink-400">
          {t('Nothing animates yet. Select an element to give it an entrance.')}
        </p>
      {:else}
        <ol class="space-y-1">
          {#each steps as s, i (s.id)}
            {@const el = findElement(page, s.id)}
            <li class="flex items-center gap-1 rounded-lg border border-ink-100 px-2 py-1.5">
              <button
                type="button"
                onclick={() => editor.select([s.id])}
                class="min-w-0 flex-1 truncate text-left text-ink-700 hover:text-brand-600"
              >
                <!-- inline: spaces between these would show -->
                <span class="mr-1 tabular-nums text-ink-400">{i + 1}.</span>{el
                  ? label(el)
                  : s.id}<span class="ml-1 text-ink-400"
                  >· {t(EFFECT_LABEL[s.effect])}{s.click ? ` · ${t('On click')}` : ''}</span
                >
              </button>
              <button
                type="button"
                aria-label={t('Move up')}
                onclick={() => move(i, -1)}
                disabled={i === 0}
                class="rounded p-1 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
              >
                <Icon icon={ArrowUp} size={12} />
              </button>
              <button
                type="button"
                aria-label={t('Move down')}
                onclick={() => move(i, 1)}
                disabled={i === steps.length - 1}
                class="rounded p-1 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
              >
                <Icon icon={ArrowDown} size={12} />
              </button>
            </li>
          {/each}
        </ol>
      {/if}
    </div>

    <div class="space-y-2">
      <span class="block font-semibold text-ink-500">{t('Page transition')}</span>
      <Segmented
        value={transition?.effect ?? 'none'}
        onChange={setTransition}
        options={[
          { value: 'none', label: t('None') },
          { value: 'fade', label: t('Fade') },
          { value: 'push', label: t('Push') },
          { value: 'zoom', label: t('Zoom') },
          { value: 'wipe', label: t('Wipe') },
          { value: 'split', label: t('Split') },
        ]}
      />
      {#if transition}
        <NumberField
          label={t('Duration')}
          suffix="ms"
          min={100}
          max={3000}
          step={100}
          value={transition.duration}
          onCommit={(duration) =>
            editPage((p) => {
              p.transition = { ...transition, duration }
            })}
        />
      {/if}
      <button
        type="button"
        data-transition-all
        class="w-full rounded-lg border border-ink-200 py-1.5 font-medium text-ink-700 hover:border-ink-300 hover:bg-ink-50"
        onclick={() =>
          editor.mapDocument((d) => {
            const own = d.pages[editor.pageIndex]?.transition
            for (const p of d.pages) {
              if (own) p.transition = { ...own }
              else delete p.transition
            }
          })}>{t('Apply to all pages')}</button
      >
    </div>
  </div>
{/if}
