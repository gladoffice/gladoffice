<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { ArrowDown, ArrowUp, Play, Plus, Trash2 } from 'lucide'
  import { ANIMATION_CSS } from '../../animation/keyframes'
  import { autoAnimate, modeForKind } from '../../animation/auto'
  import { resolveKind } from '../../export/html/kind'
  import { isVideo, sceneLength, videoLength } from '../../video/model'
  import {
    CATEGORY_TRIGGERS,
    cameraRow,
    camerasFor,
    effectLabelKey,
    effectRow,
    effectsFor,
    motionCategory,
    transitionRow,
    transitionsFor,
    triggerLabel,
    triggersOf,
    type CatalogueRow,
    type Trigger,
  } from '../../animation/catalogue'
  import {
    animationKind,
    durationOf,
    effectsOf,
    freshEffect,
    motionPaths,
    nextOrder,
    setEffects,
    setTransition,
    setTransitionParam,
    transitionToAll,
    type AnimationKind,
  } from '../../animation/effects'
  import { TRANSITIONS } from '../../animation/effects/transitions'
  import type { ParamValue } from '../../animation/registry'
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
  import { withSimulatedScroll } from '../../animation/scroll'
  import { motionLevel, reduceTimeline } from '../../animation/reduce'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { getEditorConfig } from '../config'
  import { ui } from '../uiState.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { toast } from '../overlays.svelte'
  import type {
    AnimationEffect,
    CanvasElement,
    EffectSound,
    ElementAnimation,
    ElementType,
    MotionPolicy,
    Page,
    PageCamera,
    TransitionEffect,
  } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import { AnimateIcon } from '../ui/animate-icon'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import SoundPicker from './SoundPicker.svelte'

  /**
   * The selection's effects (entrance, emphasis, exit; Add Animation for more than one),
   * picked from the motion catalogue with a live preview and their parameters, or the
   * page's animation list, transition, camera and auto-animate (docs/spec/editors.md,
   * Animate panel).
   */
  // the picker, the parameters and the previews load when the panel first shows
  const motionUi = import('./motion')

  const effectLabel = (effect: AnimationEffect) => t(effectLabelKey(effect))
  const KIND_LABEL: Record<AnimationKind, string> = {
    entrance: 'Entrance',
    emphasis: 'Emphasis',
    exit: 'Exit',
    media: 'Media',
    path: 'Motion paths',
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

  const preview = (
    ids: string[],
    a: Pick<ElementAnimation, 'effect' | 'duration' | 'path' | 'params'>,
  ) =>
    a.effect === 'scroll-theme'
      ? previewColor(ids)
      : previewOnCanvas(
          previewTimeline(
            editor.page,
            ids,
            {
              effect: a.effect,
              duration: a.duration,
              ...(a.path ? { path: a.path } : {}),
              ...(a.params ? { params: a.params } : {}),
            },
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
      kind: t(KIND_LABEL[animationKind(effect)]),
      effect: effectLabel(effect),
    })

  // ── scope: what the document is for (its template's category, else its kind)
  const templates = (() => {
    try {
      return getEditorConfig()?.templates
    } catch {
      return undefined
    }
  })()
  const templateCategory = $derived(
    editor.doc.template
      ? templates?.index.find((s) => s.id === editor.doc.template)?.category
      : undefined,
  )
  /** "Show effects anyway" on a print document: the design scope for the session */
  let anyway = $state(false)
  const found = $derived(motionCategory(editor.doc, templateCategory))
  const category = $derived(found === 'print' && anyway ? 'design' : found)

  const ids = $derived(editor.selection)
  const page = $derived(editor.page)
  const types = $derived([
    ...new Set(
      ids.flatMap((id): ElementType[] => {
        const type = findElement(editor.page, id)?.type
        return type ? [type] : []
      }),
    ),
  ])
  // text boxes with several paragraphs can build paragraph by paragraph
  const paragraphed = $derived(
    ids.length > 0 &&
      ids.every((id) => {
        const el = findElement(editor.page, id)
        return el?.type === 'text' && el.text.includes('\n')
      }),
  )
  const PATHS = $derived(motionPaths(editor.doc.width))
  /** a motion path preset at the preview sample's size */
  const samplePath = (path: string) => {
    const id = PATHS.find((p) => p.path === path)?.id
    return motionPaths(320).find((p) => p.id === id)?.path
  }

  // ── selection: its effects, the one being edited, and the trigger the picker lists
  const list = $derived(ids.length ? effectsOf(findElement(page, ids[0]) ?? {}) : [])
  let current = $state(0)
  let adding = $state(false)
  let trigger = $state<Trigger>('auto')
  const at = $derived(Math.min(current, Math.max(0, list.length - 1)))
  const anim = $derived(list[at] as ElementAnimation | undefined)
  const row = $derived(anim ? effectRow(anim.effect) : undefined)
  // a new selection starts on its first effect
  const selected = $derived(ids.join(' '))
  $effect(() => {
    void selected
    current = 0
    adding = false
  })
  // the picker lists the edited effect's trigger
  $effect(() => {
    if (anim && !adding) trigger = anim.trigger
  })
  /** the triggers offered: the category's, and the edited effect's own */
  const offered = $derived<Trigger[]>([
    ...CATEGORY_TRIGGERS[category],
    ...(anim && !adding && !CATEGORY_TRIGGERS[category].includes(anim.trigger)
      ? [anim.trigger]
      : []),
  ])
  const listTrigger = $derived(offered.includes(trigger) ? trigger : (offered[0] ?? 'auto'))
  const rows = $derived(effectsFor({ category, trigger: listTrigger, types }))

  /** change the effects of every selected element */
  const editEffects = (fn: (effects: ElementAnimation[], el: CanvasElement) => void) =>
    editor.updateElements(ids, (el) => {
      const effects = effectsOf(el).map((a) => ({ ...a }))
      fn(effects, el)
      setEffects(el, effects)
    })

  const pick = (picked: CatalogueRow, path?: string) => {
    const effect = picked.id as AnimationEffect
    const fresh = (order: number) => freshEffect(effect, order, listTrigger, path)
    if (adding || !list.length) {
      // Add Animation: one more effect, after everything on the page
      const order = nextOrder(page.elements)
      editEffects((effects) => effects.push(fresh(order)))
      current = list.length
      adding = false
    } else {
      editEffects((effects) => {
        const was = effects[at]
        if (!was) return void (effects[at] = fresh(nextOrder(page.elements)))
        // another effect starts from its own defaults
        const { path: _old, params: _params, ...kept } = was
        effects[at] = {
          ...kept,
          ...(was.effect === effect && was.params ? { params: was.params } : {}),
          effect,
          trigger: listTrigger,
          duration: was.effect === effect ? was.duration : durationOf(effect),
          ...(path ? { path } : {}),
        }
      })
    }
    preview(ids, { effect, duration: path ? 2000 : durationOf(effect), path })
  }
  const patch = (p: Partial<ElementAnimation>) =>
    editEffects((effects) => {
      if (effects[at]) effects[at] = { ...effects[at]!, ...p }
    })
  /** the edited effect's sound (docs/spec/sound-effects.md, UI); none removes it */
  const setSound = (sound: EffectSound | undefined) =>
    editEffects((effects) => {
      const e = effects[at]
      if (!e) return
      if (sound === undefined) delete e.sound
      else e.sound = sound
    })
  const remove = (i: number) => {
    editEffects((effects) => effects.splice(i, 1))
    current = Math.max(0, i - 1)
  }
  /** a trigger: the edited effect takes it when it allows it; the list follows it */
  const setTrigger = (to: Trigger) => {
    trigger = to
    if (anim && !adding && row && triggersOf(row).includes(to)) patch({ trigger: to })
  }
  /** one parameter of the edited effect; a default is removed */
  const setParam = (key: string, value: ParamValue | undefined) => {
    editEffects((effects) => {
      const e = effects[at]
      if (!e) return
      const params = { ...e.params }
      if (value === undefined) delete params[key]
      else params[key] = value
      if (Object.keys(params).length) e.params = params
      else delete e.params
    })
    const now = list[at]
    if (now) preview(ids, now)
  }

  // ── page: its animation list, transition and camera
  const timeline = $derived(buildTimeline(page, pageContext(editor.doc, page)))
  // a By Paragraph build is listed once, by its first paragraph
  const steps = $derived(listedSteps(page))

  const editPage = (fn: (p: Page) => void) =>
    editor.mapDocument((d) => fn(d.pages[editor.pageIndex]))

  /** move a step, with the steps it plays with, one place in the play order */
  const move = (i: number, dir: -1 | 1) => editPage((p) => moveStep(p, i, dir))

  /** the length auto-animate may change: the scene's, or the whole video's */
  const lengthOf = (all: boolean) =>
    !isVideo(editor.doc) ? 0 : all ? videoLength(editor.doc) : sceneLength(editor.page)
  /** Auto-animate; in a video it may time the scene, and says so (docs/spec/video.md, 2). */
  function animateAll(all: boolean) {
    const before = lengthOf(all)
    autoAnimateDoc(all)
    const after = lengthOf(all)
    if (after === before) return
    const seconds = new Intl.NumberFormat(locale.current, { maximumFractionDigits: 1 }).format(
      after / 1000,
    )
    toast(
      all
        ? t('Video length is now {seconds} s', { seconds })
        : t('Scene length is now {seconds} s', { seconds }),
    )
  }
  const autoAnimateDoc = (all: boolean) =>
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
  /** sounds are for presentations, and stay editable wherever one is set */
  const sounds = $derived(category === 'presentation')
  const setTransitionSound = (sound: EffectSound | undefined) =>
    editPage((p) => {
      if (sound === undefined) delete p.transitionSound
      else p.transitionSound = sound
    })
  const transitionRows = $derived(transitionsFor(category))
  const pickTransition = (effect: 'none' | TransitionEffect) =>
    editPage((p) => setTransition(p, effect))
  /** the transition's own options (docs/spec/motion.md, 9.20) */
  const transitionOptions = $derived(transition ? transitionRow(transition.effect) : undefined)
  const setTransitionOption = (key: string, value: ParamValue | undefined) =>
    editPage((p) => setTransitionParam(p, key, value))

  // ── the motion policy: how the document's players treat motion (docs/spec/motion.md, 9.27)
  const POLICIES: { value: MotionPolicy; label: string; hint: string }[] = [
    {
      value: 'never',
      label: 'No animation',
      hint: 'Pages show in their final state: no transitions, scroll effects or loops.',
    },
    {
      value: 'hover-only',
      label: 'No animation, keep hover effects',
      hint: 'Pages show in their final state; hover effects still play as designed.',
    },
    {
      value: 'system',
      label: "When the viewer's system allows it",
      hint: 'Viewers who ask their system for less motion see short fades only.',
    },
    {
      value: 'always',
      label: 'Always animate',
      hint: 'Ignores that setting. Flashes stay under three a second.',
    },
  ]
  const policy = $derived<MotionPolicy>(editor.doc.motion?.policy ?? 'system')
  const setPolicy = (next: MotionPolicy) => {
    if (next === policy) return
    editor.mapDocument((d) => {
      const { policy: _, ...rest } = d.motion ?? {}
      // following the system is the default: it writes nothing
      if (next !== 'system') d.motion = { ...rest, policy: next }
      else if (Object.keys(rest).length) d.motion = rest
      else delete d.motion
    })
  }

  const camera = $derived(page.camera)
  const cameraRows = $derived(camerasFor(category))
  const setCamera = (move: PageCamera['move'] | null) =>
    editPage((p) => {
      if (!move) delete p.camera
      else p.camera = { move }
    })
  const setCameraParam = (key: string, value: ParamValue | undefined) =>
    editPage((p) => {
      if (!p.camera) return
      const cam = p.camera as unknown as Record<string, unknown>
      if (value === undefined) delete cam[key]
      else cam[key] = value
    })
</script>

<!-- the previews' keyframes, while the pane is open (the show brings its own) -->
<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

{#snippet printNote()}
  <div class="print-note" data-print-note>
    <p>
      {t(
        'This design is meant for print, so it does not move. Prints and exports show it as designed.',
      )}
    </p>
    <button type="button" class="show-anyway" onclick={() => (anyway = true)}
      >{t('Show effects anyway')}</button
    >
  </div>
{/snippet}

{#if ids.length}
  <div class="animate-selection" data-animate-selection>
    {#if list.length}
      <!-- the element's effects in play order on it; the highlighted one is edited below -->
      <ol class="effects" data-effects>
        {#each list as a, i (i)}
          <li class="effect" class:on={i === at && !adding}>
            <button
              type="button"
              data-effect={a.effect}
              aria-pressed={i === at && !adding}
              onclick={() => {
                current = i
                adding = false
              }}
              class="effect-name"
            >
              <span class="step-number">{i + 1}.</span>{effectName(a.effect)}
            </button>
            <button
              type="button"
              aria-label={t('Remove animation')}
              onclick={() => remove(i)}
              class="remove-effect"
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
        onclick={() => {
          adding = !adding
          // an added effect waits for a click where clicks are offered
          if (adding) trigger = offered.includes('click') ? 'click' : (offered[0] ?? 'auto')
        }}
        class="add-animation"
        class:on={adding}
      >
        <Icon icon={Plus} size={13} />
        {t('Add animation')}
      </button>
    {/if}

    {#if category === 'print' && !list.length}
      {@render printNote()}
    {:else}
      {#if offered.length > 1}
        <div class="stack" data-trigger>
          <span class="stack-label">{t('Starts')}</span>
          <Segmented
            value={listTrigger}
            onChange={setTrigger}
            options={offered.map((v) => ({ value: v, label: t(triggerLabel(v, category)) }))}
          />
        </div>
      {/if}

      {#await motionUi then m}
        <m.MotionPicker
          mode="effect"
          {rows}
          value={adding ? undefined : anim?.effect}
          path={adding ? undefined : anim?.path}
          paths={PATHS}
          sample={(r, path) => m.effectSample(r, undefined, path ? samplePath(path) : undefined)}
          onPick={pick}
        />
      {/await}
    {/if}

    {#if anim && !adding}
      {#if paragraphed && animationKind(anim.effect) !== 'media' && anim.effect !== 'path'}
        <!-- PowerPoint's Effect Options › Sequence -->
        <div class="stack" data-sequence>
          <span class="stack-label">{t('Sequence')}</span>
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
      <div class="timing">
        {#if animationKind(anim.effect) !== 'media'}
          <NumberField
            width={48}
            label={t('Duration')}
            suffix="ms"
            min={1}
            max={20000}
            step={100}
            value={anim.duration}
            onCommit={(duration) => patch({ duration })}
          />
        {/if}
        <NumberField
          width={48}
          label={t('Delay')}
          suffix="ms"
          min={0}
          max={10000}
          step={100}
          value={anim.delay}
          onCommit={(delay) => patch({ delay })}
        />
      </div>
      {#if (anim.trigger === 'auto' || anim.trigger === 'click') && (sounds || anim.sound)}
        <SoundPicker value={anim.sound} onChange={setSound} />
      {/if}
      {#if row?.params?.length}
        {#await motionUi then m}
          <m.MotionParams {row} params={anim.params} split={anim.split} onChange={setParam} />
        {/await}
      {/if}
      <button type="button" onclick={() => preview(ids, anim)} class="preview">
        <Icon icon={Play} size={13} />
        {t('Preview')}
      </button>
    {:else if adding}
      <p class="hint">{t('Pick the effect to add.')}</p>
    {:else if category !== 'print'}
      <p class="hint">{t('Pick an effect to animate the selection.')}</p>
    {/if}
  </div>
{:else}
  <div class="page-motion">
    <div class="stack">
      <button type="button" onclick={() => animateAll(false)} class="auto-animate">
        <Icon icon={AnimateIcon} size={14} />
        {isVideo(editor.doc) ? t('Auto-animate this scene') : t('Auto-animate this page')}
      </button>
      <button type="button" onclick={() => animateAll(true)} class="auto-animate-all">
        {isVideo(editor.doc) ? t('Auto-animate all scenes') : t('Auto-animate all pages')}
      </button>
    </div>

    <div class="stack">
      <div class="steps-head">
        <span class="steps-title"
          >{isVideo(editor.doc) ? t('In this scene') : t('On this page')}</span
        >
        {#if steps.length > 0}
          <button
            type="button"
            onclick={() => previewOnCanvas(withSimulatedScroll(timeline, editor.doc.height))}
            class="preview-page"
          >
            <Icon icon={Play} size={12} />
            {isVideo(editor.doc) ? t('Preview scene') : t('Preview page')}
          </button>
        {/if}
      </div>
      {#if steps.length === 0}
        <p class="hint">
          {t('Nothing animates yet. Select an element to give it an entrance.')}
        </p>
      {:else}
        <ol class="effects">
          {#each steps as s, i (`${s.id}:${s.index ?? 0}`)}
            {@const el = findElement(page, s.id)}
            <li class="step">
              <button type="button" onclick={() => editor.select([s.id])} class="step-name">
                <!-- inline: spaces between these would show -->
                <span class="step-number">{i + 1}.</span>{el ? label(el) : s.id}<span
                  class="step-effect"
                  >· {effectName(s.effect)}{s.click ? ` · ${t('On click')}` : ''}</span
                >
              </button>
              <button
                type="button"
                aria-label={t('Move up')}
                onclick={() => move(i, -1)}
                disabled={i === 0}
                class="move"
              >
                <Icon icon={ArrowUp} size={12} />
              </button>
              <button
                type="button"
                aria-label={t('Move down')}
                onclick={() => move(i, 1)}
                disabled={i === steps.length - 1}
                class="move"
              >
                <Icon icon={ArrowDown} size={12} />
              </button>
            </li>
          {/each}
        </ol>
      {/if}
    </div>

    <div class="stack">
      <span class="stack-label"
        >{isVideo(editor.doc) ? t('Scene transition') : t('Page transition')}</span
      >
      {#if category === 'print' && !transition}
        {@render printNote()}
      {:else}
        <button
          type="button"
          aria-pressed={!transition}
          data-transition="none"
          onclick={() => pickTransition('none')}
          class="none-choice"
          class:on={!transition}>{t('None')}</button
        >
        {#await motionUi then m}
          <m.MotionPicker
            mode="transition"
            rows={transitionRows}
            value={transition?.effect}
            onPick={(r) => pickTransition(r.id as TransitionEffect)}
          />
        {/await}
      {/if}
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
        {#if transitionOptions?.params?.length}
          {#await motionUi then m}
            <m.MotionParams
              row={transitionOptions}
              params={transition.params}
              defaults={TRANSITIONS[transition.effect]?.params}
              onChange={setTransitionOption}
            />
          {/await}
        {/if}
      {/if}
      {#if sounds || page.transitionSound}
        <!-- PowerPoint's transition sound: also without a transition -->
        <SoundPicker value={page.transitionSound} onChange={setTransitionSound} />
      {/if}
      <!-- Advance Slide: on a click, and after a time (seconds) when one is set; a video's
           scene length is the timeline's (docs/spec/video.md, 1) -->
      {#if !isVideo(editor.doc)}
        <label class="advance-after" data-advance-after>
          <span class="advance-after-text">{t('Advance after (seconds)')}</span>
          <input
            type="number"
            min="0"
            step="0.5"
            class="advance-input"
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
      {/if}
      <button
        type="button"
        data-transition-all
        class="wide-action"
        onclick={() => editor.mapDocument((d) => transitionToAll(d, d.pages[editor.pageIndex]!))}
        >{isVideo(editor.doc) ? t('Apply to all scenes') : t('Apply to all pages')}</button
      >
      <button
        type="button"
        data-rehearse
        class="wide-action"
        onclick={() => {
          ui.rehearse = true
          ui.presenting = true
        }}>{t('Rehearse timings')}</button
      >
    </div>

    {#if cameraRows.length || camera}
      {@const camRow = camera ? cameraRow(camera.move) : undefined}
      <div class="stack" data-page-camera>
        <span class="stack-label">{t('Camera')}</span>
        <button
          type="button"
          aria-pressed={!camera}
          data-camera="none"
          onclick={() => setCamera(null)}
          class="none-choice"
          class:on={!camera}>{t('None')}</button
        >
        {#await motionUi then m}
          <m.MotionPicker
            mode="camera"
            rows={cameraRows}
            value={camera?.move}
            sample={(r) => m.cameraSample(r)}
            onPick={(r) => setCamera(r.id as PageCamera['move'])}
          />
          {#if camera && camRow}
            <m.MotionParams
              row={camRow}
              params={{
                ...(camera.amount !== undefined ? { amount: camera.amount } : {}),
                ...(camera.direction ? { direction: camera.direction } : {}),
              }}
              onChange={setCameraParam}
            />
          {/if}
        {/await}
      </div>
    {/if}

    {#if category !== 'print'}
      <fieldset class="stack" data-motion-policy>
        <legend class="policy-legend">{t('Animation for viewers')}</legend>
        {#each POLICIES as o (o.value)}
          <label class="policy" class:on={policy === o.value}>
            <input
              type="radio"
              name="motion-policy"
              value={o.value}
              checked={policy === o.value}
              onchange={() => setPolicy(o.value)}
              class="policy-radio"
            />
            <span class="policy-text">
              <span class="policy-name">{t(o.label)}</span>
              <span class="policy-hint">{t(o.hint)}</span>
            </span>
          </label>
        {/each}
      </fieldset>
    {/if}
  </div>
{/if}

<style>
  .print-note > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .print-note {
    border-radius: 0.5rem;
    background-color: var(--color-ink-50);
    padding: 0.75rem;
    color: var(--color-ink-600);
  }

  .show-anyway {
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .show-anyway:hover {
      text-decoration-line: underline;
    }
  }

  /* the selection's effects */
  .animate-selection > :global(:not(:last-child)) {
    margin-block-end: 1rem;
  }

  .animate-selection,
  .page-motion {
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .effects > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .effect,
  .step {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .effect.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
  }

  .effect-name,
  .step-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    color: var(--color-ink-700);
  }

  .step-number {
    margin-right: 0.25rem;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .remove-effect,
  .move {
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .remove-effect:hover,
    .move:hover {
      background-color: var(--color-ink-100);
    }

    .remove-effect:hover {
      color: var(--color-danger);
    }
  }

  /* Add animation, and None for transitions and camera moves: pressed or not */
  .add-animation,
  .none-choice {
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .add-animation {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
  }

  .none-choice {
    width: 100%;
    border-radius: 0.375rem;
    padding-inline: 0.375rem;
    padding-block: 0.375rem;
    font-weight: 500;
  }

  .add-animation.on,
  .none-choice.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .add-animation:not(.on):hover,
    .none-choice:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .stack > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .stack-label {
    display: block;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .timing {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .preview {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .hint {
    color: var(--color-ink-400);
  }

  /* the page's motion: auto-animate, its steps, transition, camera, viewers */
  .page-motion > :global(:not(:last-child)) {
    margin-block-end: 1.25rem;
  }

  .auto-animate {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  .auto-animate-all {
    width: 100%;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .preview:hover,
    .auto-animate-all:hover {
      background-color: var(--color-ink-200);
    }

    .auto-animate:hover {
      background-color: var(--color-brand-700);
    }
  }

  .steps-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .steps-title {
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .preview-page {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .preview-page:hover {
      background-color: var(--color-brand-50);
    }

    .step-name:hover {
      color: var(--color-brand-600);
    }
  }

  .step-effect {
    margin-left: 0.25rem;
    color: var(--color-ink-400);
  }

  .advance-after {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .advance-after-text {
    color: var(--color-ink-600);
  }

  .advance-input {
    height: 1.75rem;
    width: 5rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .wide-action {
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .wide-action:hover {
      border-color: var(--color-ink-300);
      background-color: var(--color-ink-50);
    }
  }

  /* Animation for viewers */
  .policy-legend {
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .policy {
    display: flex;
    cursor: pointer;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .policy.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .policy:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .policy-radio {
    margin-top: 0.125rem;
    accent-color: var(--color-brand-600);
  }

  .policy-text {
    min-width: 0;
  }

  .policy-name {
    display: block;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .policy-hint {
    display: block;
    color: var(--color-ink-400);
  }
</style>
