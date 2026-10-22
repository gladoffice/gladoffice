<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ArrowDown, ArrowUp, Play, Plus, Sparkles, Trash2 } from 'lucide'
  import { ANIMATION_CSS } from '../../animation/keyframes'
  import { autoAnimate, modeForKind } from '../../animation/auto'
  import { resolveKind } from '../../export/html/kind'
  import {
    EMPHASIS_EFFECTS,
    ENTRANCE_EFFECTS,
    EXIT_EFFECTS,
    animationKind,
    durationOf,
    effectsOf,
    freshEffect,
    motionPaths,
    nextOrder,
    setEffects,
    setTransition,
    transitionToAll,
    type AnimationKind,
  } from '../../animation/effects'
  import { artboardPlayer } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import {
    buildTimeline,
    listedSteps,
    moveStep,
    pageContext,
    previewTimeline,
    type Timeline,
  } from '../../animation/timeline'
  import { effectOf } from '../../animation/effects/index'
  import { withSimulatedScroll } from '../../animation/scroll'
  import { motionLevel, reduceTimeline } from '../../animation/reduce'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'
  import { t } from '../../i18n'
  import type {
    AnimationEffect,
    CanvasElement,
    ElementAnimation,
    Page,
    TransitionEffect,
  } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /**
   * The selection's effects (entrance, emphasis, exit; Add Animation for more than one),
   * or the page's animation list, transition and auto-animate.
   */
  // count up, scroll parallax and the newer effects have no labels yet (they need
  // translations; TODO.md): they show by their ids
  const EFFECT_LABEL: Partial<Record<AnimationEffect, string>> = {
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
    pulse: 'Pulse',
    spin: 'Spin',
    grow: 'Grow/Shrink',
    teeter: 'Teeter',
    disappear: 'Disappear',
    'fade-out': 'Fade',
    'fly-out-down': 'Fly out down',
    'fly-out-up': 'Fly out up',
    'fly-out-left': 'Fly out to left',
    'fly-out-right': 'Fly out to right',
    'wipe-out': 'Wipe',
    'zoom-out': 'Zoom',
    'shrink-turn': 'Shrink & turn',
    path: 'Motion path',
    // batch 3, websites (docs/spec/motion.md, 9.11)
    'scroll-scrub': 'Scrub with scroll',
    'pin-scrub': 'Pin while scrolling',
    'sticky-stack': 'Sticky stack',
    'h-scroll': 'Scroll sideways',
    'fixed-backdrop': 'Fixed backdrop',
    'scroll-theme': 'Page color by section',
    'scroll-fade': 'Fade out on scroll',
    'scroll-value': 'Number by scroll',
    marquee: 'Marquee',
    'hover-tilt': 'Tilt on hover',
    // the gallery effects (docs/spec/motion.md, 9.13); English in the other languages until translated
    'radial-stagger': 'Radial stagger',
    'ripple-ring': 'Ripple rings',
    quake: 'Quake',
    'needle-sweep': 'Needle sweep',
    'neon-strike': 'Neon strike',
    'skew-settle': 'Skew settle',
    deal: 'Deal',
    explode: 'Explode',
    'callout-draw': 'Callout draw',
    inscribe: 'Inscribe',
    pendulum: 'Pendulum',
    'fire-flicker': 'Fire flicker',
    'lamp-flicker': 'Lamp flicker',
    'letters-converge': 'Letters converge',
    'slider-reveal': 'Before and after',
    'row-build': 'Row build',
  }
  const effectLabel = (effect: AnimationEffect) => {
    const label = EFFECT_LABEL[effect]
    return label ? t(label) : effect
  }
  /** the gallery's kinds: a website's also has scroll and hover effects (9.11) */
  type GalleryKind = AnimationKind | 'web'
  const KIND_LABEL: Record<GalleryKind, string> = {
    entrance: 'Entrance',
    emphasis: 'Emphasis',
    exit: 'Exit',
    media: 'Media',
    path: 'Motion paths',
    web: 'Scroll & hover',
  }
  const WEB_EFFECTS: AnimationEffect[] = [
    'scroll-scrub',
    'pin-scrub',
    'sticky-stack',
    'h-scroll',
    'fixed-backdrop',
    'scroll-theme',
    'scroll-fade',
    'scroll-value',
    'marquee',
    'hover-tilt',
  ]
  const kindOf = (effect: AnimationEffect): GalleryKind =>
    WEB_EFFECTS.includes(effect) ? 'web' : animationKind(effect)
  /** the trigger a web effect plays on (scroll, loop, hover); others keep theirs, or auto */
  const triggerFor = (
    effect: AnimationEffect,
    was: ElementAnimation['trigger'],
  ): ElementAnimation['trigger'] => {
    if (!WEB_EFFECTS.includes(effect)) return was === 'auto' || was === 'click' ? was : 'auto'
    const kind = effectOf(effect).kind
    return kind === 'loop' ? 'loop' : kind === 'hover' ? 'hover' : 'scroll'
  }
  /** a page colour's preview: the canvas page fades to it and back */
  function previewColor(ids: string[]) {
    const el = findElement(editor.page, ids[0] ?? '')
    const color = el ? effectsOf(el).find((a) => a.effect === 'scroll-theme')?.params?.color : null
    const node = document.querySelector<HTMLElement>('.artboard-viewport [data-artboard-page]')
    if (typeof color !== 'string' || !node || typeof node.animate !== 'function') return
    const was = getComputedStyle(node).backgroundColor
    node.animate(
      [
        { backgroundColor: was },
        { backgroundColor: color, offset: 0.3 },
        { backgroundColor: color, offset: 0.7 },
        { backgroundColor: was },
      ],
      { duration: 1800, easing: 'ease-in-out' },
    )
  }

  /** the preview playing on the canvas: a new preview, or closing the pane, ends it */
  let stopPreview: (() => void) | null = null
  $effect(() => () => stopPreview?.())

  /** play a timeline on the canvas (the editor's own page view), then settle */
  function previewOnCanvas(timeline: Timeline) {
    stopPreview?.()
    const root = document.querySelector<HTMLElement>('.artboard-viewport')
    if (!root) return
    const player = artboardPlayer(root, reduceTimeline(timeline, motionLevel()), livePieces)
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      if (stopPreview !== stop) return
      stopPreview = null
      clearTimeout(timer)
      player.cancel()
    }
    stopPreview = stop
    player.reset()
    void player.playAuto().then(() => {
      const step = () => {
        if (stopPreview !== stop) return
        timer = setTimeout(player.next() ? step : stop, 900)
      }
      step()
    })
  }

  const preview = (ids: string[], effect: AnimationEffect, duration: number, path?: string) =>
    effect === 'scroll-theme'
      ? previewColor(ids)
      : previewOnCanvas(
          previewTimeline(
            editor.page,
            ids,
            { effect, duration, ...(path ? { path } : {}) },
            pageContext(editor.doc, editor.page),
          ),
        )

  function label(el: CanvasElement): string {
    if (el.type === 'text') return el.text.replace(/\s+/g, ' ').slice(0, 28) || t('Text')
    if (el.type === 'image') return t('Image')
    if (el.type === 'group') return t('Group')
    if (el.type === 'line') return t('Line')
    return t('Shape')
  }
  /** an effect as the lists show it: its kind and its name */
  const effectName = (effect: AnimationEffect) =>
    t('{kind}: {effect}', {
      kind: t(KIND_LABEL[kindOf(effect)]),
      effect: effectLabel(effect),
    })

  const ids = $derived(editor.selection)
  const page = $derived(editor.page)
  // a video or audio clip can also be played by the show
  const media = $derived(
    ids.length > 0 && ids.every((id) => findElement(editor.page, id)?.type === 'media'),
  )
  // text boxes with several paragraphs can build paragraph by paragraph
  const paragraphed = $derived(
    ids.length > 0 &&
      ids.every((id) => {
        const el = findElement(editor.page, id)
        return el?.type === 'text' && el.text.includes('\n')
      }),
  )
  const site = $derived(resolveKind(editor.doc) === 'site')
  const KINDS = $derived<GalleryKind[]>([
    'entrance',
    'emphasis',
    'exit',
    'path',
    ...(media ? (['media'] as const) : []),
    ...(site ? (['web'] as const) : []),
  ])
  const GALLERY: Record<GalleryKind, AnimationEffect[]> = {
    entrance: ENTRANCE_EFFECTS,
    emphasis: EMPHASIS_EFFECTS,
    exit: EXIT_EFFECTS,
    media: ['play', 'pause', 'stop'],
    path: [],
    web: WEB_EFFECTS,
  }
  const PATHS = $derived(motionPaths(editor.doc.width))

  // ── selection: its effects, the one being edited, and the gallery's kind
  const list = $derived(ids.length ? effectsOf(findElement(page, ids[0]) ?? {}) : [])
  let current = $state(0)
  let adding = $state(false)
  let kind = $state<GalleryKind>('entrance')
  const at = $derived(Math.min(current, Math.max(0, list.length - 1)))
  const anim = $derived(list[at] as ElementAnimation | undefined)
  // a new selection starts on its first effect, the gallery on that effect's kind
  const selected = $derived(ids.join(' '))
  $effect(() => {
    void selected
    current = 0
    adding = false
  })
  $effect(() => {
    if (anim && !adding) kind = kindOf(anim.effect)
  })

  /** change the effects of every selected element */
  const editEffects = (fn: (effects: ElementAnimation[], el: CanvasElement) => void) =>
    editor.updateElements(ids, (el) => {
      const effects = effectsOf(el).map((a) => ({ ...a }))
      fn(effects, el)
      setEffects(el, effects)
    })

  const pick = (effect: AnimationEffect, path?: string) => {
    const fresh = (order: number, trigger: ElementAnimation['trigger']) =>
      freshEffect(effect, order, triggerFor(effect, trigger), path)
    if (adding || !list.length) {
      // Add Animation: one more effect, after everything on the page, on a click
      const order = nextOrder(page.elements)
      const trigger = list.length ? 'click' : 'auto'
      editEffects((effects) => effects.push(fresh(order, trigger)))
      current = list.length
      adding = false
    } else {
      editEffects((effects) => {
        const was = effects[at]
        const { path: _old, ...kept } = was ?? fresh(nextOrder(page.elements), 'auto')
        effects[at] = was
          ? {
              ...kept,
              effect,
              trigger: triggerFor(effect, kept.trigger),
              duration: was.effect === effect ? was.duration : durationOf(effect),
              ...(path ? { path } : {}),
            }
          : fresh(nextOrder(page.elements), 'auto')
      })
    }
    if (path) preview(ids, effect, 2000, path)
    else preview(ids, effect, durationOf(effect))
  }
  const patch = (p: Partial<ElementAnimation>) =>
    editEffects((effects) => {
      if (effects[at]) effects[at] = { ...effects[at]!, ...p }
    })
  const remove = (i: number) => {
    editEffects((effects) => effects.splice(i, 1))
    current = Math.max(0, i - 1)
  }

  // ── page: its animation list and transition
  const timeline = $derived(buildTimeline(page, pageContext(editor.doc, page)))
  // a By Paragraph build is listed once, by its first paragraph
  const steps = $derived(listedSteps(page))

  const editPage = (fn: (p: Page) => void) =>
    editor.mapDocument((d) => fn(d.pages[editor.pageIndex]))

  /** move a step, with the steps it plays with, one place in the play order */
  const move = (i: number, dir: -1 | 1) => editPage((p) => moveStep(p, i, dir))

  const animateAll = (all: boolean) =>
    editor.mapDocument((d) => {
      d.pages = d.pages.map((p, i) =>
        all || i === editor.pageIndex
          ? autoAnimate(
              p,
              modeForKind(resolveKind(d)),
              { width: d.width, height: pageHeight(d, p) },
              i,
              d.pages[i - 1],
            )
          : p,
      )
    })

  const transition = $derived(page.transition)
  const TRANSITIONS: { value: 'none' | TransitionEffect; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'fade', label: 'Fade' },
    { value: 'push', label: 'Push' },
    { value: 'wipe', label: 'Wipe' },
    { value: 'split', label: 'Split' },
    { value: 'zoom', label: 'Zoom' },
    { value: 'circle', label: 'Circle' },
    { value: 'cover', label: 'Cover' },
    { value: 'uncover', label: 'Uncover' },
    { value: 'dissolve', label: 'Dissolve' },
    { value: 'random', label: 'Random' },
    { value: 'morph', label: 'Morph' },
  ]
  const pickTransition = (effect: 'none' | TransitionEffect) =>
    editPage((p) => setTransition(p, effect))
</script>

<!-- the previews' keyframes, while the pane is open (the show brings its own) -->
<svelte:head>
  {@html `<style>${ANIMATION_CSS}</style>`}
</svelte:head>

{#if ids.length}
  <div class="space-y-4 px-3 pb-4 text-xs" data-animate-selection>
    {#if list.length}
      <!-- the element's effects in play order on it; the highlighted one is edited below -->
      <ol class="space-y-1" data-effects>
        {#each list as a, i (i)}
          <li
            class="flex items-center gap-1 rounded-lg border px-2 py-1.5 {i === at && !adding
              ? 'border-brand-400 bg-brand-50'
              : 'border-ink-100'}"
          >
            <button
              type="button"
              data-effect={a.effect}
              aria-pressed={i === at && !adding}
              onclick={() => {
                current = i
                adding = false
              }}
              class="min-w-0 flex-1 truncate text-left text-ink-700"
            >
              <span class="mr-1 tabular-nums text-ink-400">{i + 1}.</span>{effectName(a.effect)}
            </button>
            <button
              type="button"
              aria-label={t('Remove animation')}
              onclick={() => remove(i)}
              class="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-danger"
            >
              <Icon icon={Trash2} size={12} />
            </button>
          </li>
        {/each}
      </ol>
      <button
        type="button"
        data-add-animation
        aria-pressed={adding}
        onclick={() => (adding = !adding)}
        class="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition-colors {adding
          ? 'border-brand-400 bg-brand-50 text-brand-700'
          : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
      >
        <Icon icon={Plus} size={13} />
        {t('Add animation')}
      </button>
    {/if}

    <Segmented
      value={kind}
      onChange={(k) => (kind = k)}
      options={KINDS.map((k) => ({ value: k, label: t(KIND_LABEL[k]) }))}
    />
    <div class="grid grid-cols-2 gap-1.5" data-effect-gallery={kind}>
      {#each kind === 'path' ? PATHS : [] as p (p.id)}
        {@const on = !adding && anim?.effect === 'path' && anim.path === p.path}
        <button
          type="button"
          aria-pressed={on}
          data-pick-path={p.id}
          onclick={() => pick('path', p.path)}
          class="rounded-lg border px-2 py-2 text-left font-medium transition-colors {on
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'}"
        >
          {t(p.label)}
        </button>
      {/each}
      {#each GALLERY[kind] as effect (effect)}
        {@const on = !adding && anim?.effect === effect}
        <button
          type="button"
          aria-pressed={on}
          data-pick-effect={effect}
          onclick={() => pick(effect)}
          class="rounded-lg border px-2 py-2 text-left font-medium transition-colors {on
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'}"
        >
          {effectLabel(effect)}
        </button>
      {/each}
    </div>

    {#if anim && !adding}
      <div class="space-y-2" hidden={WEB_EFFECTS.includes(anim.effect)}>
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
      {#if paragraphed && animationKind(anim.effect) !== 'media' && anim.effect !== 'path'}
        <!-- PowerPoint's Effect Options › Sequence -->
        <div class="space-y-2" data-sequence>
          <span class="block font-semibold text-ink-500">{t('Sequence')}</span>
          <Segmented
            value={anim.byParagraph ? 'paragraph' : 'one'}
            onChange={(v) =>
              editEffects((effects) => {
                const e = effects[at]
                if (e && v === 'paragraph') e.byParagraph = true
                else if (e) delete e.byParagraph
              })}
            options={[
              { value: 'one', label: t('As one object') },
              { value: 'paragraph', label: t('By paragraph') },
            ]}
          />
        </div>
      {/if}
      <div class="flex flex-wrap gap-2">
        {#if animationKind(anim.effect) !== 'media'}
          <NumberField
            width={40}
            label={t('Duration')}
            suffix="ms"
            min={1}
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
      <button
        type="button"
        onclick={() => preview(ids, anim.effect, anim.duration)}
        class="flex items-center gap-1.5 rounded-lg bg-ink-100 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-200"
      >
        <Icon icon={Play} size={13} />
        {t('Preview')}
      </button>
    {:else if adding}
      <p class="text-ink-400">{t('Pick the effect to add.')}</p>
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
        class="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 font-semibold text-on-brand hover:bg-brand-700"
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
            onclick={() => previewOnCanvas(withSimulatedScroll(timeline, editor.doc.height))}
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
          {#each steps as s, i (`${s.id}:${s.index ?? 0}`)}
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
                  >· {effectName(s.effect)}{s.click ? ` · ${t('On click')}` : ''}</span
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
      <!-- PowerPoint's transitions gallery -->
      <div class="grid grid-cols-3 gap-1" data-transitions>
        {#each TRANSITIONS as tr (tr.value)}
          {@const on = (transition?.effect ?? 'none') === tr.value}
          <button
            type="button"
            aria-pressed={on}
            data-transition={tr.value}
            onclick={() => pickTransition(tr.value)}
            class="rounded-md border px-1.5 py-1.5 font-medium transition-colors {on
              ? 'border-brand-400 bg-brand-50 text-brand-700'
              : 'border-ink-200 text-ink-700 hover:bg-ink-50'}">{t(tr.label)}</button
          >
        {/each}
      </div>
      {#if transition}
        <NumberField
          label={t('Duration')}
          suffix="ms"
          min={100}
          max={3000}
          step={100}
          value={transition.duration}
          onCommit={(duration) => editPage((p) => setTransition(p, transition.effect, duration))}
        />
      {/if}
      <!-- Advance Slide: on a click, and after a time (seconds) when one is set -->
      <label class="flex items-center justify-between gap-2" data-advance-after>
        <span class="text-ink-600">{t('Advance after (seconds)')}</span>
        <input
          type="number"
          min="0"
          step="0.5"
          class="h-7 w-20 rounded-md border border-ink-200 bg-surface px-1.5 text-right tabular-nums"
          value={page.advanceAfter === undefined ? '' : page.advanceAfter / 1000}
          onchange={(e) => {
            const v = e.currentTarget.value.trim()
            editPage((p) => {
              if (v === '' || !Number.isFinite(Number(v))) delete p.advanceAfter
              else p.advanceAfter = Math.max(0, Math.round(Number(v) * 1000))
            })
          }}
        />
      </label>
      <button
        type="button"
        data-transition-all
        class="w-full rounded-lg border border-ink-200 py-1.5 font-medium text-ink-700 hover:border-ink-300 hover:bg-ink-50"
        onclick={() => editor.mapDocument((d) => transitionToAll(d, d.pages[editor.pageIndex]!))}
        >{t('Apply to all pages')}</button
      >
      <button
        type="button"
        data-rehearse
        class="w-full rounded-lg border border-ink-200 py-1.5 font-medium text-ink-700 hover:border-ink-300 hover:bg-ink-50"
        onclick={() => {
          ui.rehearse = true
          ui.presenting = true
        }}>{t('Rehearse timings')}</button
      >
    </div>
  </div>
{/if}
